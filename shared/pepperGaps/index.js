// shared/pepperGaps/index.js: what a person can do in Macaroonie, page by page,
// and how far Pepper gets with each (31 Dec 2026). The Docs page section
// "What Pepper can't do yet" draws it (admin/src/components/ai/PepperGaps.jsx);
// docs/claude/areas/pepper.md says how it was checked and how to keep it.
//
// Each area keeps its lines in shared/pepperGaps/<area>.js (the area slugs of
// docs/claude/areas), so two sessions never edit the same list. An area file
// exports:
//   area      its slug
//   checked   the day its lines were last read against the code (YYYY-MM-DD)
//   lines     one per thing a person can do (below)
//   skipped   [[route, why]]: routes that change something and are no line of
//             their own (a step of another line, a draft, a device's own call)
//   toolNotes [{ tool, kind, note }]: what was found about a tool beside the
//             lines. kind: words (its description says other than its code),
//             stale (the page has something it doesn't know), who (it asks
//             another permission than the route), limit, bug
//
// A line:
//   id        '<area>.<slug>', never reused
//   page      the page's address in shared/nav, or null when it isn't done on
//             a page of the menu (a device, the phone app, a guest's page)
//   where     the page's name, or where it is done
//   what      what the person does, in their words
//   kind      one of KINDS
//   guest     true when a guest does it, not staff (the website chat, WhatsApp)
//   pepper    how far Pepper gets today, one of STATES:
//               yes   a tool does what the page does
//               part  a tool does some of it (`missing` says what is left)
//               form  open_form opens the page's own form; the person saves it
//               page  Pepper can only link to the page or explain it
//               no    not even that
//   tools     Pepper's tools that do it or part of it (api/src/ai/tools)
//   form      the form open_form opens for it (shared/forms.js)
//   routes    the routes the page uses for it ('METHOD /path')
//   proof     what was read that shows it, with the file
//   check     how the line was checked: 'read' (one reader), 'second' (a second
//             reader tried to prove it wrong) or 'ran' (its tool was also run
//             on a test database)
// and, for a line Pepper doesn't fully do:
//   missing   what a part line leaves out
//   says      what a person would say to Pepper that fails today
//   buildOn   what there is to build on
//   size      small | medium | large
//   worth     high | medium | low, with `who`: who does it and how often
//   risk      some of RISKS, with `riskNote`
//   onPurpose { why, where, again }: left out because that was decided, and
//             where; `again` is a question for the owner, when there is one.
//             Such a line is not a gap to close.
//
// The area files are imported by name in files.js, not gathered from the
// folder: shared/ is loaded by Node and by Vite (shared/nav/index.js says why).

import { FILES } from './files.js'

export const KINDS = ['see', 'add', 'change', 'delete', 'approve', 'send', 'print', 'export', 'import', 'setup']
export const STATES = ['yes', 'part', 'form', 'page', 'no']
export const SIZES = ['small', 'medium', 'large']
export const WORTH = ['high', 'medium', 'low']
export const RISKS = ['money', 'guest_data', 'staff_data', 'permission', 'no_undo', 'guests_see', 'allergens', 'device']
export const CHECKS = ['read', 'second', 'ran']
export const NOTE_KINDS = ['words', 'stale', 'who', 'limit', 'bug']

// How a line reads on the page: a state is its `pepper` value, or 'purpose'
// for one left out on purpose.
export const STATE_WORDS = {
  yes: 'Pepper does it',
  part: 'Does part of it',
  form: 'Opens the form',
  page: 'Only links to the page',
  no: 'Can\'t',
  purpose: 'Left out on purpose',
}
export const KIND_WORDS = {
  see: 'See', add: 'Add', change: 'Change', delete: 'Delete', approve: 'Approve', send: 'Send',
  print: 'Print', export: 'Export', import: 'Import', setup: 'Set up',
}
export const SIZE_WORDS = { small: 'Small', medium: 'Medium', large: 'Large' }
export const WORTH_WORDS = { high: 'Worth a lot', medium: 'Worth something', low: 'Worth little' }
export const RISK_WORDS = {
  money: 'Money', guest_data: 'Guests\' details', staff_data: 'Staff\'s details', permission: 'Who may do it',
  no_undo: 'Can\'t be undone', guests_see: 'Guests see it', allergens: 'Allergens', device: 'A device in the venue',
}
export const NOTE_WORDS = {
  words: 'Says other than it does', stale: 'Behind the page', who: 'Asks another permission', limit: 'A limit', bug: 'Looks wrong',
}
export const CHECK_WORDS = { read: 'Read by one reader', second: 'Checked by a second reader', ran: 'Its tool was run on a test database' }

// The areas' names, as CLAUDE.md's table has them, in plain words.
export const AREA_LABELS = {
  bookings: 'Table bookings', cash: 'Cash-up and sales imports', core: 'Venues, logins and roles', dashboards: 'Dashboards',
  display: 'Customer displays', emails: 'Guest emails', forecast: 'Sales forecast', hs: 'Food safety and checklists',
  hub: 'Venue hub and printing', kiosk: 'Kiosks', kitchen: 'Kitchen screens', 'local-info': 'Local info', loyalty: 'Loyalty',
  menus: 'Menus', ordering: 'Online ordering', pepper: 'Pepper itself', purchasing: 'Supplier orders',
  recipes: 'Recipes and costing', reports: 'Reports', rota: 'Staff and rota', scene: 'Live restaurant',
  screens: 'Digital signage', shell: 'Home, Settings and the side menu', stock: 'Stock', testing: 'Test platform', texts: 'Texts to guests',
  till: 'Till', vouchers: 'Gift vouchers', website: 'Website and brand',
  work: 'How we work',
}

/** Every area with its lines, in the order of files.js. */
export const GAP_AREAS = FILES.map(([area, mod]) => ({
  area, label: AREA_LABELS[area] ?? area, checked: mod.checked ?? null,
  lines: (mod.lines || []).map(l => ({ ...l, area })),
  skipped: mod.skipped || [], toolNotes: mod.toolNotes || [],
}))

/** Every line, each with its area. */
export const GAP_LINES = GAP_AREAS.flatMap(a => a.lines)

/** A line's state: 'purpose' when it is left out on purpose, else its `pepper` value. */
export const stateOf = line => (line.onPurpose ? 'purpose' : line.pepper)

// The report tools. A line that only they answer holds for someone with Use on
// Reports as well as the page's own permission (ask_data's check): a person who
// can open the page with View alone gets nothing from Pepper there.
export const REPORT_TOOLS = ['ask_data', 'run_report', 'build_report', 'get_report', 'list_reports', 'export_report', 'send_report']

/** True when Pepper reaches the line through the report tools alone. */
export const viaReports = line => !!line.tools?.length && line.tools.every(t => REPORT_TOOLS.includes(t))

/** A gap is something Pepper doesn't fully do and that wasn't left out on purpose. */
export const isGap = line => line.pepper !== 'yes' && !line.onPurpose

/** How many lines are in each state: { total, gaps, yes, part, form, page, no, purpose }. */
export function countLines(lines) {
  const out = { total: lines.length, gaps: 0, yes: 0, part: 0, form: 0, page: 0, no: 0, purpose: 0 }
  for (const l of lines) {
    out[stateOf(l)] += 1
    if (isGap(l)) out.gaps += 1
  }
  return out
}

/** The counts of each area, for the table: [{ area, label, checked, ...countLines() }]. */
export const areaCounts = () => GAP_AREAS.map(a => ({ area: a.area, label: a.label, checked: a.checked, ...countLines(a.lines) }))

// Looking is what a `see`, `print` or `export` line is; every other kind changes something.
const LOOKS = ['see', 'print', 'export']

/** Of what staff can look at and of what they can change, how much Pepper reaches
 *  (all of it or part): { look: { total, reached }, change: { total, reached } }.
 *  Lines left out on purpose, and what a guest does, are not counted. */
export function lookAndChange(lines) {
  const out = { look: { total: 0, reached: 0 }, change: { total: 0, reached: 0 } }
  for (const l of lines) {
    if (l.onPurpose || l.guest) continue
    const half = LOOKS.includes(l.kind) ? out.look : out.change
    half.total += 1
    if (l.pepper === 'yes' || l.pepper === 'part') half.reached += 1
  }
  return out
}

const RANK = { high: 0, medium: 1, low: 2, small: 0, large: 2 }
/** Gaps first worth closing: worth the most, then the smallest, then by id. */
export function byWorth(a, b) {
  return (RANK[a.worth] ?? 3) - (RANK[b.worth] ?? 3) || (RANK[a.size] ?? 3) - (RANK[b.size] ?? 3) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)
}

const has = (text, words) => words.every(w => text.includes(w))
/** The lines a set of filters leaves. Every filter is optional:
 *  area, state (a STATES value, 'purpose' or 'gaps'), kind, size, worth, risk,
 *  who ('staff' | 'guests'), text (every word must be in the line's words). */
export function filterLines(lines, { area, state, kind, size, worth, risk, who, text } = {}) {
  const words = String(text || '').toLowerCase().split(/\s+/).filter(Boolean)
  return lines.filter(l => {
    if (area && l.area !== area) return false
    if (state === 'gaps' ? !isGap(l) : state && stateOf(l) !== state) return false
    if (kind && l.kind !== kind) return false
    if (size && l.size !== size) return false
    if (worth && l.worth !== worth) return false
    if (risk && !(l.risk || []).includes(risk)) return false
    if (who === 'guests' && !l.guest) return false
    if (who === 'staff' && l.guest) return false
    if (words.length) {
      const hay = [l.what, l.where, l.missing, l.says, l.buildOn, l.who, l.note, ...(l.tools || []), l.form, ...(l.routes || [])].filter(Boolean).join(' ').toLowerCase()
      if (!has(hay, words)) return false
    }
    return true
  })
}

const str = v => typeof v === 'string' && v.trim() !== ''
// Typographic quotes, arrows and invisible characters break builds elsewhere (CLAUDE.md rule 25).
const ODD = /[\u2018\u2019\u201C\u201D\u2192\u00A0\uFEFF]/

/** What is wrong with the list's own shape, as sentences; empty when nothing is.
 *  shared/test/pepperGaps.test.mjs fails on any. It checks the lines against
 *  themselves, not against the tools, routes and pages they name. */
export function gapProblems(areas = GAP_AREAS) {
  const out = []
  const ids = new Set()
  for (const a of areas) {
    if (!AREA_LABELS[a.area]) out.push(a.area + ': no name in AREA_LABELS')
    if (!/^\d{4}-\d{2}-\d{2}$/.test(a.checked || '')) out.push(a.area + ': checked is not a day')
    for (const l of a.lines) {
      const at = l.id || a.area + ': a line with no id'
      const say = m => out.push(at + ': ' + m)
      if (!str(l.id) || !/^[a-z0-9-]+\.[a-z0-9-]+$/.test(l.id)) say('its id is not <area>.<slug>')
      if (ids.has(l.id)) say('its id is used twice')
      ids.add(l.id)
      if (!(l.page === null || (str(l.page) && l.page.startsWith('/')))) say('page is an address or null')
      if (!str(l.where) || !str(l.what) || !str(l.proof)) say('where, what and proof are all needed')
      if (!KINDS.includes(l.kind)) say('kind ' + l.kind)
      if (!STATES.includes(l.pepper)) say('pepper ' + l.pepper)
      if (!CHECKS.includes(l.check)) say('check ' + l.check)
      if (!Array.isArray(l.tools) || !Array.isArray(l.routes)) say('tools and routes are lists')
      if ((l.pepper === 'yes' || l.pepper === 'part') && !l.tools?.length) say('names no tool')
      if (l.pepper === 'form' && !str(l.form)) say('names no form')
      if (l.pepper === 'page' && l.page === null) say('links to no page')
      if (l.onPurpose && !(str(l.onPurpose.why) && str(l.onPurpose.where))) say('left out on purpose needs why and where')
      if (isGap(l)) {
        if (l.pepper === 'part' && !str(l.missing)) say('doesn\'t say what is missing')
        if (!str(l.says) || !str(l.buildOn) || !str(l.who)) say('a gap needs says, buildOn and who')
        if (!SIZES.includes(l.size) || !WORTH.includes(l.worth)) say('a gap needs a size and a worth')
      }
      for (const r of l.risk || []) if (!RISKS.includes(r)) say('risk ' + r)
      for (const k of ['what', 'where', 'missing', 'says', 'buildOn', 'who', 'riskNote', 'proof', 'note']) if (typeof l[k] === 'string' && ODD.test(l[k])) say(k + ' holds a typographic quote, an arrow or an invisible character')
    }
    for (const s of a.skipped) if (!(Array.isArray(s) && str(s[0]) && str(s[1]))) out.push(a.area + ': a skipped route needs the route and why')
    for (const n of a.toolNotes) if (!(str(n.tool) && NOTE_KINDS.includes(n.kind) && str(n.note))) out.push(a.area + ': a tool note needs tool, kind and note')
  }
  return out
}
