// scripts/session-timings.mjs on small made-up session logs: a request written as
// several log entries (one per content block, the same requestId and usage) counts
// once, the model's time runs to a request's last block, the agents' logs are
// totalled apart from the lead and with it, and context and compactions are read.
import { test, after } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { PRICES } from '../../session-timings.mjs'

const SCRIPT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../session-timings.mjs')
const MODEL = Object.keys(PRICES)[0]
const FROM = '2026-01-05T10:00:00Z', TO = '2026-01-05T11:00:00Z'

const at = (h, m, s = 0) => new Date(Date.UTC(2026, 0, 5, h, m, s)).toISOString()
const usage = (input, output, read, write) => ({ input_tokens: input, output_tokens: output, cache_read_input_tokens: read, cache_creation_input_tokens: write })
const ask = (time, extra = {}) => ({ type: 'user', timestamp: time, ...extra, message: { role: 'user', content: 'go on' } })
const result = (time, id, extra = {}) => ({ type: 'user', timestamp: time, ...extra, message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: id, content: 'ok' }] } })
const entry = (time, requestId, messageId, block, u, extra = {}) => ({
  type: 'assistant', timestamp: time, ...(requestId ? { requestId } : {}), ...extra,
  message: { ...(messageId ? { id: messageId } : {}), model: MODEL, role: 'assistant', content: [block], usage: u },
})
const thinking = { type: 'thinking', thinking: '...' }
const text = { type: 'text', text: '...' }
const bash = (id, command) => ({ type: 'tool_use', id, name: 'Bash', input: { command, description: command } })
const read = (id, file) => ({ type: 'tool_use', id, name: 'Read', input: { file_path: file } })
const compaction = (time, pre, post, extra = {}) => ({
  type: 'system', subtype: 'compact_boundary', timestamp: time, ...extra, content: 'Conversation compacted',
  compactMetadata: { trigger: 'auto', preTokens: pre, postTokens: post, durationMs: 45000 },
})

const uA = usage(1000, 30000, 1000000, 20000)
const uB = usage(500, 10000, 3000000, 0)
const uC = usage(100, 5000, 5000000, 10000)
const uD = usage(200, 1000, 6000000, 0)
const lead = [
  compaction(at(9, 30), 300000, 30000),                                     // before the window
  ask(at(10, 0)),
  entry(at(10, 1), 'req_A', 'msg_A', thinking, uA),                         // request A: three blocks
  entry(at(10, 1, 30), 'req_A', 'msg_A', text, uA),
  entry(at(10, 2), 'req_A', 'msg_A', bash('t1', 'node --test api/test/x.test.mjs'), uA),
  result(at(10, 5), 't1'),
  entry(at(10, 6), 'req_B', 'msg_B', text, uB),                             // request B: two blocks
  entry(at(10, 7), 'req_B', 'msg_B', read('t2', 'api/src/app.js'), uB),
  result(at(10, 7, 30), 't2'),
  { type: 'assistant', timestamp: at(10, 8), message: { id: 'msg_syn', model: '<synthetic>', role: 'assistant', content: [text], usage: usage(0, 0, 0, 0) } },
  entry(at(10, 9), null, 'msg_C', thinking, uC),                            // request C: no requestId, two blocks of one message
  entry(at(10, 9, 10), null, 'msg_C', text, uC),
  ask(at(10, 9, 30)),
  entry(at(10, 10), null, null, text, uD),                                  // request D: neither id, the entry itself
  compaction(at(10, 20), 370000, 35000),
  entry(at(10, 30), 'req_S', 'msg_S', text, uA, { isSidechain: true }),      // a sidechain record in the lead's log
  entry(at(11, 30), 'req_Z', 'msg_Z', text, uA),                            // after the window
]

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'session-timings-'))
after(() => fs.rmSync(dir, { recursive: true, force: true }))
const write = (file, rows) => {
  fs.mkdirSync(path.dirname(file), { recursive: true })
  fs.writeFileSync(file, rows.map(r => JSON.stringify(r)).join('\n') + '\n')
}
const LOG = path.join(dir, 'session.jsonl')
const AGENTS = path.join(dir, 'session', 'subagents')
const side = { isSidechain: true }
write(LOG, lead)
write(path.join(AGENTS, 'agent-a1.jsonl'), [
  ask(at(10, 15), side),
  entry(at(10, 16), 'req_a1', 'msg_a1', thinking, usage(100, 2000, 50000, 1000), side),
  entry(at(10, 16, 20), 'req_a1', 'msg_a1', { type: 'tool_use', id: 't3', name: 'Grep', input: { pattern: 'x' } }, usage(100, 2000, 50000, 1000), side),
  result(at(10, 16, 40), 't3', side),
])
write(path.join(AGENTS, 'workflows', 'wf_1', 'agent-b2.jsonl'), [
  ask(at(10, 30), side),
  entry(at(10, 31), 'req_b2', 'msg_b2', thinking, usage(50, 4000, 80000, 0), side),
  entry(at(10, 31, 10), 'req_b2', 'msg_b2', text, usage(50, 4000, 80000, 0), side),
  entry(at(10, 31, 20), 'req_b2', 'msg_b2', text, usage(50, 4000, 80000, 0), side),
  compaction(at(10, 40), 360000, 30000, side),
  entry(at(10, 41), 'req_b3', 'msg_b3', text, usage(10, 1000, 30000, 5000), side),
])
// A workflow's journal is not an agent, and an agent from another day has nothing in the window.
write(path.join(AGENTS, 'workflows', 'wf_1', 'journal.jsonl'), [entry(at(10, 50), 'req_j', 'msg_j', text, uA, side)])
write(path.join(AGENTS, 'agent-old.jsonl'), [ask('2026-01-04T10:00:00Z', side), entry('2026-01-04T10:01:00Z', 'req_old', 'msg_old', text, uA, side)])

const run = (...args) => execFileSync(process.execPath, [SCRIPT, '--from', FROM, '--to', TO, ...args], { encoding: 'utf8' })
const json = (...args) => JSON.parse(run('--json', ...args))
const cost = us => {
  const p = PRICES[MODEL]
  return +us.reduce((s, u) => s + (u.input_tokens * p[0] + u.output_tokens * p[1] + u.cache_read_input_tokens * p[2] + u.cache_creation_input_tokens * p[3]) / 1e6, 0).toFixed(2)
}

test('a request written as several log entries is counted once', () => {
  const r = json('--log', LOG)
  assert.equal(r.requests, 4)              // A, B, C by its message id, D by its entry; not the synthetic one, the sidechain one or Z
  assert.equal(r.log_entries, 8)
  assert.deepEqual(r.tokens, { input: 1800, output: 46000, cache_read: 15000000, cache_write: 30000 })
  assert.equal(r.cost_usd_estimate, cost([uA, uB, uC, uD]))
  assert.deepEqual(r.models, [MODEL])
  assert.equal(r.agents, null)
  assert.equal(r.all, null)
})

test('tool calls by phase, and the model time runs to the last block of each request', () => {
  const r = json('--log', LOG)
  assert.equal(r.tool_calls, 2)
  assert.deepEqual(r.phases, { 'run tests': { calls: 1, minutes: 3 }, 'find and read code': { calls: 1, minutes: 0.5 } })
  assert.equal(r.tool_minutes, 3.5)
  // A 10:00 to 10:02, B 10:05 to 10:07, C 10:07:30 to 10:09:10, D 10:09:30 to 10:10: 370 s.
  assert.equal(r.model_minutes, 6.2)
})

test('context per request and the compactions in the window', () => {
  const r = json('--log', LOG)
  // input + cache read + cache write: A 1,021,000, B 3,000,500, C 5,010,100, D 6,000,200.
  assert.deepEqual(r.context_per_request, { median: 4005300, max: 6000200 })
  assert.deepEqual(r.compactions, [{ at: at(10, 20), trigger: 'auto', tokens_before: 370000, tokens_after: 35000, seconds: 45 }])
})

test('--with-agents totals the agents apart and with the lead', () => {
  const r = json('--log', LOG, '--with-agents')
  assert.equal(r.requests, 4)
  assert.equal(r.agents.count, 2)
  assert.equal(r.agents.requests, 3)
  assert.equal(r.agents.log_entries, 6)
  assert.equal(r.agents.tool_calls, 1)
  assert.deepEqual(r.agents.tokens, { input: 160, output: 7000, cache_read: 160000, cache_write: 6000 })
  assert.equal(r.agents.compactions.length, 1)
  assert.equal(r.agents.compactions[0].tokens_before, 360000)
  assert.deepEqual(r.agents.context_per_request, { median: 51100, max: 80050 })
  assert.equal(r.all.requests, 7)
  assert.equal(r.all.tool_calls, 3)
  assert.deepEqual(r.all.tokens, { input: 1960, output: 53000, cache_read: 15160000, cache_write: 36000 })
  assert.deepEqual(r.all.compactions.map(c => c.at), [at(10, 20), at(10, 40)])
  assert.equal(r.all.cost_usd_estimate, cost([uA, uB, uC, uD, usage(100, 2000, 50000, 1000), usage(50, 4000, 80000, 0), usage(10, 1000, 30000, 5000)]))
})

test('the text report names requests, entries, context, compactions and the agents', () => {
  const out = run('--log', LOG, '--with-agents', '--label', 'step')
  assert.match(out, /^step: 60 min, 2 tool calls, 4 model requests \(8 log entries\)/)
  assert.match(out, /context per request: median 4\.0M, largest 6\.0M tokens; compactions 1 \(10:20 370k to 35k\)/)
  assert.match(out, /Agents: 2 agents, 1 tool calls, 3 model requests/)
  assert.match(out, /All \(lead and agents\): 3 tool calls, 7 model requests, 2 compactions/)
})

test('--agent still reads one agent log, whose records are sidechain', () => {
  const file = path.join(AGENTS, 'agent-a1.jsonl')
  assert.equal(json('--log', file, '--agent').requests, 1)
  assert.equal(json('--log', file).requests, 0)
})
