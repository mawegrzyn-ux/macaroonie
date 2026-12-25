// The evaluation set against the stand-in model, shared by its test files
// (pepper-eval and pepper-eval-<part>: the set in parts, so CI's shards share
// it out): each task's reference calls as the model's
// replies, and the run every task has to pass.
import assert from 'node:assert/strict'

export function evalScripts(claude) {
  /**
   * The stand-in's replies for one trial, message by message: each message's
   * calls in their steps (one model turn per step: a call that reads an earlier
   * one's result comes a step later), the answers of the tools' own model calls
   * after the first step (a task's `readers`: make_rule's reader, the new
   * location planner, as JSON), then that message's closing words (`replies`).
   */
  function scriptFor(calls, closing = 'Done.', readers = [], replies = null) {
    claude.script.length = 0
    const messages = Math.max(1, replies?.length || 0, ...calls.map(c => c.message || 1))
    let n = 0
    for (let m = 1; m <= messages; m++) {
      const mine = calls.filter(c => (c.message || 1) === m)
      const steps = [...new Set(mine.map(c => c.step || 1))].sort((a, b) => a - b)
      steps.forEach((step, i) => {
        claude.script.push(() => ({
          stop_reason: 'tool_use',
          content: mine.filter(c => (c.step || 1) === step).map(c => ({ type: 'tool_use', id: 'toolu_eval_' + (n++), name: c.tool, input: c.input })),
        }))
        if (m === 1 && i === 0) {
          for (const r of readers) {
            claude.script.push(body => ({ stop_reason: 'end_turn', content: [{ type: 'text', text: JSON.stringify(typeof r === 'function' ? r(body) : r) }] }))
          }
        }
      })
      claude.script.push(() => ({ stop_reason: 'end_turn', content: [{ type: 'text', text: replies?.[m - 1] ?? closing }] }))
    }
  }
  const scriptTask = async (task, ctx, calls = null) => scriptFor(
    calls || await task.reference(ctx), task.expect === 'nothing' ? 'What time, and for how many?' : 'Done.',
    task.readers ? task.readers(ctx) : [], task.replies ? task.replies(ctx) : null)

  /** Every task passes when the model makes its reference calls, and no change task's check passes before. */
  async function allPass(tasks, runTasks) {
    const early = []
    const run = await runTasks(tasks, {
      async before(task, ctx) {
        if (['change', 'answer'].includes(task.expect) && (await task.check(ctx, { calls: [] })) === true) early.push(task.id)
        await scriptTask(task, ctx)
      },
    })
    assert.deepEqual(early, [], 'checks that already pass before anything is asked (or with no tool called)')
    const failed = run.results.filter(r => !r.pass).map(r => r.id + ': ' + r.reason + ' ' + JSON.stringify(r.cards))
    assert.deepEqual(failed, [])
    // Each change task's cards were confirmed and went through.
    for (const r of run.results.filter(x => x.expect === 'change' && tasks.find(t => t.id === x.id).cards !== 'none')) {
      assert.ok(r.cards.length >= 1, r.id + ' made a card')
      assert.ok(r.cards.every(c => c.pressed === 'confirm' && c.status === 'done'), r.id + ' ' + JSON.stringify(r.cards))
    }
    // Usage from the trial's own model requests (migration 271).
    assert.equal(run.totals.trials, tasks.length)
    assert.ok(run.results.every(r => r.requests >= 1 && r.input_tokens > 0 && r.ms > 0))
    assert.ok(run.totals.cost_usd > 0)
  }

  return { scriptFor, scriptTask, allPass }
}
