// shared/pepperGaps/cover.js: does the list still cover the app? (1 Jan 2027)
//
// The list was read against the code once. From then on this is what keeps it
// whole: a page of the menu, a tool, a form or a route that changes something
// with no place in the list is named, and so is anything the list names that
// the app no longer has. api/test/pepper-gaps-cover.test.mjs hands it what the
// running app really has and fails on any, so the list changes in the same
// pull request as the app.
//
// It can't see that a line is out of date: a gap whose tool was built, or a
// tool that learned something, still reads as it did. A new tool has to be
// named in a line, which is when its line is put right.

import { GAP_AREAS } from './index.js'

const LOOKS = new Set(['GET', 'HEAD', 'OPTIONS'])
/** True for a route that changes something: 'POST /api/x', by its method. */
export const changes = route => !LOOKS.has(route.split(' ')[0])

/**
 * What is missing from the list, and what it names that isn't there, as
 * sentences that say where to put it right; empty when it covers the app.
 *   routes  every route the app answers ('METHOD /path'), guests', devices'
 *           and other companies' too: a call that is no person's goes in
 *           `skipped` with why
 *   pages   the paths of the menu's pages (shared/nav)
 *   tools   the names of Pepper's tools, staff's and guests'
 *   forms   the keys of the forms open_form opens (shared/forms.js)
 */
export function coverProblems({ routes, pages, tools, forms }, areas = GAP_AREAS) {
  const out = []
  const has = { routes: new Set(routes), pages: new Set(pages), tools: new Set(tools), forms: new Set(forms) }
  const named = { routes: new Set(), pages: new Set(), tools: new Set(), forms: new Set() }
  const name = (kind, value, at) => {
    if (value == null) return
    named[kind].add(value)
    if (!has[kind].has(value)) out.push(at + ' names ' + value + ', which the app no longer has: change or remove it')
  }
  for (const a of areas) {
    for (const l of a.lines) {
      name('pages', l.page, l.id)
      name('forms', l.form, l.id)
      for (const t of l.tools) name('tools', t, l.id)
      for (const r of l.routes) name('routes', r, l.id)
    }
    for (const [route] of a.skipped) name('routes', route, 'skipped in ' + a.area + '.js')
    for (const n of a.toolNotes) if (!has.tools.has(n.tool)) out.push('toolNotes in ' + a.area + '.js names ' + n.tool + ', which the app no longer has: change or remove it')
  }
  const sorted = (kind, fits = () => true) => [...has[kind]].filter(x => !named[kind].has(x) && fits(x)).sort()
  for (const r of sorted('routes', changes)) out.push(r + ' changes something and is in no line: add it to one, or to `skipped` with why')
  for (const p of sorted('pages')) out.push('The page ' + p + ' has no line: add one for each thing a person does on it')
  for (const t of sorted('tools')) out.push('The tool ' + t + ' is in no line: name it in the line of what it does, and change that line\'s `pepper`')
  for (const f of sorted('forms')) out.push('The form ' + f + ' is in no line: name it in the line of what it does')
  return out
}
