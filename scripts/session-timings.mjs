#!/usr/bin/env node
// Where the time went in a Claude Code session, between two moments, from the
// session's own log (docs/claude/estimates/README.md): every tool call with when it
// started and ended, the model's own time between calls, tokens and an
// estimate of what they cost, the context each request sent, the compactions,
// and what the commits in the window changed.
//
//   node scripts/session-timings.mjs --log <session.jsonl> --from <ISO> --to <ISO>
//        [--label "48.1 build"] [--commits <from>..<to>] [--json] [--agent] [--with-agents]
//
// --agent reads an agent's own log (<session>/subagents/agent-<id>.jsonl), whose records are sidechain.
// --with-agents also reads the session's agent logs (<session>/subagents/agent-*.jsonl and
// <session>/subagents/workflows/<run id>/agent-*.jsonl) in the same window, and totals them
// apart from the lead and with it (lead, agents, all), with the number of agents.
//
// The log is ~/.claude/projects/<project>/<session id>.jsonl. Times are UTC.
// Claude Code writes one log entry per content block of a response (thinking, text, each
// tool call), each with the response's requestId and the same usage, so a request is counted
// once by its requestId (else its message id, else the entry): counting entries doubles the
// tokens and cost. A request belongs to the window its first entry is in.
// Phases come from the tool and, for shell commands, the command itself
// (PHASES below): a guess from the words, good enough to see where time goes.
import fs from 'node:fs'
import path from 'node:path'
import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

// $ per million tokens: input, output, cache read, cache write (5 minutes).
export const PRICES = {
  'claude-opus-5-5': [4, 20, 0.2, 5],
  'claude-fable-5-2': [8, 40, 0.2, 10],
  'claude-sonnet-5-5': [2, 10, 0.1, 2.5],
  'claude-haiku-5-5': [0.1, 0.5, 0.01, 0.125],
}

// A tool call's phase. Shell commands by their words, first match wins.
const PHASES = [
  ['wait for CI or a deploy', /until .*gh api|check-runs|actions\/runs|get_check_runs/],
  ['wait for a background run', /^\s*until |tasks\/[a-z0-9]+\.output/],
  ['run tests', /node[^|]*--test|npm test|--test-reporter/],
  ['build (vite)', /vite build/],
  ['test database setup', /test-env\.sh|migrate\.js|pg_ctlcluster|redis-server/],
  ['git and push', /^\s*(cd [^&]+&& )?git (add|commit|push|merge|fetch|stash|checkout|log|status|diff|rev-parse)/],
  ['edit by script', /python3 - <<|sed -i|cat > |cat >> |tee /],
  ['check (syntax, areas, characters)', /node --check|check-areas|grep -nP|bad=\{/],
  ['find and read code', /\b(grep|sed -n|cat|head|tail|ls|find|wc|awk)\b/],
]
const TOOL_PHASE = {
  Read: 'find and read code', Grep: 'find and read code', Glob: 'find and read code',
  Edit: 'edit (Edit / Write)', Write: 'edit (Edit / Write)',
  Agent: 'agents', SendMessage: 'agents',
  ToolSearch: 'tool loading', TaskCreate: 'tracking', TaskUpdate: 'tracking',
}
function phaseOf(name, input) {
  if (name === 'Bash') {
    const cmd = String(input?.command || '')
    for (const [p, re] of PHASES) if (re.test(cmd)) return p
    return 'other shell'
  }
  if (name.startsWith('mcp__github__')) return /check_runs/.test(JSON.stringify(input || {})) ? 'wait for CI or a deploy' : 'pull request (GitHub)'
  if (name.startsWith('mcp__')) return 'other tools'
  return TOOL_PHASE[name] || 'other tools'
}

// Each line of a file, read in pieces: a session log can outgrow one string.
export function* lines(file) {
  const fd = fs.openSync(file, 'r')
  const buf = Buffer.alloc(1 << 22)
  let rest = Buffer.alloc(0)
  try {
    let n
    while ((n = fs.readSync(fd, buf, 0, buf.length, null)) > 0) {
      const chunk = Buffer.concat([rest, buf.subarray(0, n)])
      let start = 0, i
      while ((i = chunk.indexOf(10, start)) >= 0) {
        yield chunk.toString('utf8', start, i)
        start = i + 1
      }
      rest = chunk.subarray(start)
    }
    if (rest.length) yield rest.toString('utf8')
  } finally {
    fs.closeSync(fd)
  }
}

// Only these entries matter; the log is mostly other bookkeeping, skipped before parsing.
const WANTED = /"type":\s*"(assistant|user|system)"/

// One log's requests, tool calls and compactions in [from, to].
export function readLog(file, { from, to, sidechain = false }) {
  const calls = new Map()      // tool_use id -> { name, phase, what, start, end }
  const requests = new Map()   // requestId -> { first, last, since, model, usage, effort, entries }
  const compactions = []
  let lastResultAt = null      // the last tool result or user message: where the model's time starts
  let entries = 0
  for (const line of lines(file)) {
    if (!line || !WANTED.test(line)) continue
    let r
    try { r = JSON.parse(line) } catch { continue }
    if (r.isSidechain && !sidechain) continue
    const at = r.timestamp ? new Date(r.timestamp).getTime() : null
    if (!at || at < from - 3600e3 || at > to + 3600e3) continue
    const content = r.message?.content
    if (r.type === 'assistant' && r.message) {
      if (r.message.model === '<synthetic>') continue   // Claude Code's own placeholder, no request
      entries++
      const key = r.requestId || r.message.id || `entry ${r.uuid || entries}`
      let q = requests.get(key)
      if (!q) {
        q = { first: at, last: at, since: lastResultAt, model: r.message.model, usage: {}, effort: r.perTurnEffort || r.effort || null, entries: 0 }
        requests.set(key, q)
        lastResultAt = null
      }
      q.entries++
      q.last = Math.max(q.last, at)
      // Every entry of a request carries the same usage; should they differ, the fullest is kept.
      const u = r.message.usage || {}
      if ((u.output_tokens || 0) >= (q.usage.output_tokens || 0)) q.usage = u
      for (const c of Array.isArray(content) ? content : []) {
        if (c.type === 'tool_use') {
          const what = c.input?.description || c.input?.command?.slice(0, 80) || c.input?.file_path || c.input?.pattern || c.name
          calls.set(c.id, { name: c.name, phase: phaseOf(c.name, c.input), what, start: at, end: null })
        }
      }
    } else if (r.type === 'user') {
      for (const c of Array.isArray(content) ? content : []) {
        if (c.type === 'tool_result' && calls.has(c.tool_use_id)) calls.get(c.tool_use_id).end = at
      }
      lastResultAt = at
    } else if (r.type === 'system' && r.subtype === 'compact_boundary' && at >= from && at <= to) {
      const m = r.compactMetadata || {}
      compactions.push({
        at: r.timestamp, trigger: m.trigger || null, tokens_before: m.preTokens ?? null, tokens_after: m.postTokens ?? null,
        seconds: m.durationMs != null ? +(m.durationMs / 1000).toFixed(1) : null,
      })
    }
  }
  const inWindow = t => t >= from && t <= to
  return {
    file,
    calls: [...calls.values()].filter(c => inWindow(c.start)),
    requests: [...requests.values()].filter(q => inWindow(q.first)),
    compactions,
  }
}

// The session's agent logs: plain agents and each workflow run's.
export function agentLogs(log) {
  const dir = path.join(path.dirname(log), path.basename(log, '.jsonl'), 'subagents')
  const out = []
  const add = d => {
    for (const f of fs.readdirSync(d)) if (/^agent-.*\.jsonl$/.test(f)) out.push(path.join(d, f))
  }
  if (!fs.existsSync(dir)) return out
  add(dir)
  const runs = path.join(dir, 'workflows')
  if (fs.existsSync(runs)) {
    for (const run of fs.readdirSync(runs)) {
      const d = path.join(runs, run)
      if (fs.statSync(d).isDirectory()) add(d)
    }
  }
  return out.sort()
}

// A log last written before the window, or begun after it, has nothing in it.
function mayOverlap(file, from, to) {
  if (fs.statSync(file).mtimeMs < from) return false
  for (const line of lines(file)) {
    if (!line) continue
    try {
      return !(new Date(JSON.parse(line).timestamp).getTime() > to + 3600e3)
    } catch {
      return true
    }
  }
  return false
}

const median = xs => {
  if (!xs.length) return 0
  const s = [...xs].sort((a, b) => a - b), n = s.length
  return n % 2 ? s[(n - 1) / 2] : Math.round((s[n / 2 - 1] + s[n / 2]) / 2)
}

// Totals over one or more logs read by readLog().
export function summarise(parts) {
  const calls = parts.flatMap(p => p.calls), requests = parts.flatMap(p => p.requests)
  const byPhase = {}
  for (const c of calls) {
    const ms = Math.max(0, (c.end ?? c.start) - c.start)
    const p = (byPhase[c.phase] ||= { calls: 0, ms: 0 })
    p.calls++
    p.ms += ms
  }
  const toolMs = Object.values(byPhase).reduce((s, p) => s + p.ms, 0)
  // The model's own time: from the result or message a request answers to its answer's last block.
  let modelMs = 0
  for (const q of requests) if (q.since != null && q.first - q.since < 30 * 60e3) modelMs += q.last - q.since
  const usage = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, cost: 0 }
  const models = new Set(), efforts = new Set(), context = []
  for (const q of requests) {
    const u = q.usage
    const add = { input: u.input_tokens || 0, output: u.output_tokens || 0, cacheRead: u.cache_read_input_tokens || 0, cacheWrite: u.cache_creation_input_tokens || 0 }
    for (const key of Object.keys(add)) usage[key] += add[key]
    const p = PRICES[q.model]
    if (p) usage.cost += (add.input * p[0] + add.output * p[1] + add.cacheRead * p[2] + add.cacheWrite * p[3]) / 1e6
    context.push(add.input + add.cacheRead + add.cacheWrite)
    if (q.model) models.add(q.model)
    if (q.effort) efforts.add(q.effort)
  }
  return {
    tool_calls: calls.length,
    requests: requests.length,
    log_entries: requests.reduce((s, q) => s + q.entries, 0),
    tool_minutes: +(toolMs / 60e3).toFixed(1),
    model_minutes: +(modelMs / 60e3).toFixed(1),
    phases: Object.fromEntries(Object.entries(byPhase).sort((a, b) => b[1].ms - a[1].ms)
      .map(([name, v]) => [name, { calls: v.calls, minutes: +(v.ms / 60e3).toFixed(1) }])),
    tokens: { input: usage.input, output: usage.output, cache_read: usage.cacheRead, cache_write: usage.cacheWrite },
    cost_usd_estimate: +usage.cost.toFixed(2),
    context_per_request: { median: median(context), max: context.length ? Math.max(...context) : 0 },
    compactions: parts.flatMap(p => p.compactions).sort((a, b) => a.at.localeCompare(b.at)),
    models: [...models],
    efforts: [...efforts],
  }
}

// What the commits changed, by kind of file.
function changedBy(commits) {
  const KINDS = [
    ['migration', /^migrations\//], ['test', /(^|\/)test\/|\.test\.m?js$/],
    ['docs and notes', /^docs\/|^changes\/|\/pages\/(help|docs)\/|^CHANGE\.md|^CLAUDE\.md|README/],
    ['code', /./],
  ]
  const changed = {}
  const out = execFileSync('git', ['diff', '--numstat', commits], { encoding: 'utf8' })
  for (const l of out.split('\n').filter(Boolean)) {
    const [add, del, file] = l.split('\t')
    const kind = KINDS.find(([, re]) => re.test(file))[0]
    const k = (changed[kind] ||= { files: 0, added: 0, removed: 0 })
    k.files++
    k.added += Number(add) || 0
    k.removed += Number(del) || 0
  }
  return changed
}

export function timings({ log, from, to, label = '', commits = null, agent = false, withAgents = false }) {
  const lead = readLog(log, { from, to, sidechain: agent })
  let agents = null, all = null
  if (withAgents) {
    const read = agentLogs(log).filter(f => mayOverlap(f, from, to)).map(f => readLog(f, { from, to, sidechain: true }))
    const active = read.filter(p => p.requests.length || p.calls.length || p.compactions.length)
    agents = { count: active.length, ...summarise(active) }
    all = summarise([lead, ...active])
  }
  const slowest = lead.calls
    .map(c => ({ what: c.what, phase: c.phase, s: Math.round(((c.end ?? c.start) - c.start) / 1000) }))
    .sort((a, b) => b.s - a.s).slice(0, 6)
  return {
    label, from: new Date(from).toISOString(), to: new Date(to).toISOString(),
    minutes: +((to - from) / 60e3).toFixed(1),
    ...summarise([lead]),
    slowest_calls: slowest,
    agents, all,
    changed: commits ? changedBy(commits) : null,
  }
}

const short = n => n >= 1e6 ? (n / 1e6).toFixed(1) + 'M' : n >= 1e3 ? Math.round(n / 1e3) + 'k' : String(n)
const tokensLine = s => `${s.tokens.output} out, ${s.tokens.input + s.tokens.cache_write} new in, ${s.tokens.cache_read} cached; about $${s.cost_usd_estimate}`
const contextLine = s => `context per request: median ${short(s.context_per_request.median)}, largest ${short(s.context_per_request.max)} tokens; ` +
  `compactions ${s.compactions.length}` +
  (s.compactions.length ? ' (' + s.compactions.map(c => `${c.at.slice(11, 16)} ${short(c.tokens_before ?? 0)} to ${short(c.tokens_after ?? 0)}`).join(', ') + ')' : '')

function main(argv) {
  const arg = (name, def = null) => {
    const i = argv.indexOf('--' + name)
    return i >= 0 ? argv[i + 1] : def
  }
  const log = arg('log')
  const from = new Date(arg('from')).getTime()
  const to = new Date(arg('to')).getTime()
  if (!log || !from || !to) {
    console.error('usage: session-timings.mjs --log <jsonl> --from <ISO> --to <ISO> [--label x] [--commits a..b] [--json] [--agent] [--with-agents]')
    process.exit(2)
  }
  const r = timings({
    log, from, to, label: arg('label', ''), commits: arg('commits'),
    agent: argv.includes('--agent'), withAgents: argv.includes('--with-agents'),
  })
  if (argv.includes('--json')) { console.log(JSON.stringify(r, null, 2)); return }
  console.log(`${r.label || 'Window'}: ${r.minutes} min, ${r.tool_calls} tool calls, ${r.requests} model requests (${r.log_entries} log entries)`)
  console.log(`  in tools ${r.tool_minutes} min, the model's own time ${r.model_minutes} min`)
  for (const [name, v] of Object.entries(r.phases)) console.log(`  ${name.padEnd(36)} ${String(v.calls).padStart(3)} calls  ${v.minutes} min`)
  console.log('  slowest:', r.slowest_calls.map(s => `${s.what} (${s.s}s)`).join('; '))
  console.log(`  tokens: ${tokensLine(r)}; ${r.models.join(', ')} ${r.efforts.join(', ')}`)
  console.log(`  ${contextLine(r)}`)
  if (r.agents) {
    const a = r.agents
    console.log(`Agents: ${a.count} agents, ${a.tool_calls} tool calls, ${a.requests} model requests; in tools ${a.tool_minutes} min, the model's own time ${a.model_minutes} min (added over the agents)`)
    console.log(`  tokens: ${tokensLine(a)}`)
    console.log(`  ${contextLine(a)}`)
    console.log(`All (lead and agents): ${r.all.tool_calls} tool calls, ${r.all.requests} model requests, ${r.all.compactions.length} compactions`)
    console.log(`  tokens: ${tokensLine(r.all)}`)
  }
  if (r.changed) for (const [kind, v] of Object.entries(r.changed)) console.log(`  changed ${kind}: ${v.files} files, +${v.added} -${v.removed}`)
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main(process.argv.slice(2))
