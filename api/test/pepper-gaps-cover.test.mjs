// What Pepper can't do yet (shared/pepperGaps) still covers the app: every
// page of the menu, every tool, every form and every route that changes
// something is in a line, or is skipped there with why, and the list names
// nothing that is gone. The rule is shared/pepperGaps/cover.js; its own tests
// are in shared/test/pepperGaps.test.mjs. Here it meets the running app.
//
// It failed on your branch? You added or removed something the list names.
// Each sentence says what, and the file is shared/pepperGaps/<area>.js (its
// shape is the first comment of index.js there).
import { test, after } from 'node:test'
import assert from 'node:assert/strict'
import { getApp, closeApp } from './support/app.mjs'
import { audienceTools } from '../src/ai/tools/index.js'
import { coverProblems, changes } from '../../shared/pepperGaps/cover.js'
import { NAV_PAGES } from '../../shared/nav/index.js'
import { FORM_KEYS } from '../../shared/forms.js'

after(closeApp)

test('the list of what Pepper can and can\'t do covers the app', async () => {
  const app = await getApp()
  const routes = [...new Set(app.routeList.map(r => r.method + ' ' + r.url))]
  const tools = [...audienceTools('staff'), ...audienceTools('guest')].map(t => t.name)
  // Reading nothing would pass everything.
  assert.ok(routes.filter(changes).length > 900, 'the app\'s routes were read: ' + routes.length)
  assert.ok(tools.length > 200 && NAV_PAGES.length > 50 && FORM_KEYS.length > 10, 'the tools, pages and forms were read')
  const problems = coverProblems({ routes, pages: NAV_PAGES.map(p => p.path), tools, forms: FORM_KEYS })
  assert.equal(problems.length, 0, problems.length + ' to put right in shared/pepperGaps/<area>.js:\n- ' + problems.join('\n- '))
})
