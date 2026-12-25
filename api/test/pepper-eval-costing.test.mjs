// Pepper's evaluation tasks for costing (api/eval/tasks/costing.mjs) against the
// stand-in model, as pepper-eval.test.mjs runs the rest of the set.
import test from 'node:test'
import { startFakeClaude } from './support/fake-claude.mjs'
import { evalScripts } from './support/evalScript.mjs'

const claude = await startFakeClaude()
const { closeApp } = await import('./support/app.mjs')
const { loadTasks, runTasks } = await import('../eval/harness.mjs')
const { allPass } = evalScripts(claude)
test.after(async () => { await claude.close(); await closeApp() })

test('every costing task passes on its reference calls, and no change task passes before', { timeout: 20 * 60_000 }, async () =>
  allPass((await loadTasks()).filter(t => t.file === 'costing'), runTasks))
