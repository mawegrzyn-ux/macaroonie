// src/reports/access.js
//
// Who may do what with reports (docs/REPORTS.md 17). What data a person
// sees is the engine's business: every run is compiled as the person
// looking, against the modules the catalogue names. This file is about the
// reports themselves.
//
//   Reports View      open and run reports shared with them and the starter
//                     reports; change the period and venues; drill
//   Reports Use       build and save their own; download files
//   Reports Manage    every report in the group; share one with roles or
//                     everyone; offer one to the team as a starter
//
//   reportPerson(req)        the caller: { tenantId, sub, email, level, levels,
//                            roleId, canUse, canManage, catalogue, ctx } (ctx
//                            is what run.js takes; catalogue the group's own,
//                            tenantCatalogue())
//   rightsOn(row, person)    { open, edit, share } on a saved report
//   openTo(tx, person)       the same "open" rule as a SQL condition on `r`
//   runsFor(subject, levels) { runs, needs }: whether the person may report
//                            on the subject, else the area they would need
//   checkedSpec(raw, person, { strict }) a definition tidied and checked as the person
//                            (nothing is read); throws ReportError
//   refuseOtherVenues(person, spec, params)
//                            404 when a definition or a run names another
//                            group's venue (the app's rule for venue ids)
//   groupVenues(person)      every venue of the group, the open ones first
//                            ([{ id, name, timezone, is_active, is_training }]): names in
//                            requests and plans are matched among these
//   recordRun(person, run)   one row of report_runs (never throws)
//   insertRun(tx, person, run)  the same row inside a transaction of the
//                            caller's (a kept file's row beside it): its id
//   limitPepperRuns(person)  429 once Pepper has run PEPPER_RUNS_PER_MINUTE
//                            reports for the person in the last minute
//   cleanUpReportRuns()      hourly: run records after 400 days
//   cleanUpPrintLinks()      hourly: print links a day after they ran out

import { withTenant, systemSql } from '../config/db.js'
import { asSystem, currentLimit } from '../config/venueLimit.js'
import { permissionLevels } from '../middleware/auth.js'
import { httpError } from '../middleware/error.js'
import { effectiveRoleId } from '../services/roles.js'
import { permissionAtLeast, MODULES } from '../config/modules.js'
import { CATALOGUE, CATALOGUE_MODULES, canReportOn, tenantCatalogue } from './catalogue/index.js'
import { compileReport, ReportError } from './compile.js'
import { normaliseReport, reportProblems, resolveParams, rowId } from '../../../shared/reports/spec.js'
import { todayIn } from '../../../shared/reports/period.js'

const MODULE_LABELS = Object.fromEntries(MODULES.map(m => [m.key, m.label]))
const KEEP_RUN_DAYS = 400
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export async function reportPerson(req) {
  const levels = await permissionLevels(req, [...CATALOGUE_MODULES, 'reports'])
  // Everyone's reports are the group's: someone limited to certain venues keeps
  // their own and opens what is shared with them (docs/VENUE_ACCESS.md 4).
  const limited = currentLimit() !== null
  const level = limited && levels.reports === 'manage' ? 'use' : levels.reports || 'none'
  const canManage = permissionAtLeast(level, 'manage')
  // The catalogue with the group's own fields (migration 285), read once per request.
  const catalogue = await tenantCatalogue(req.tenantId)
  return {
    tenantId: req.tenantId,
    sub: req.user.sub,
    email: req.user.email || null,
    level,
    levels,
    // Only "shared with these roles" asks which role the person has.
    roleId: canManage ? null : await effectiveRoleId(req),
    canUse: permissionAtLeast(level, 'use'),
    canManage,
    catalogue,
    ctx: { tenantId: req.tenantId, userKey: req.user.sub, levels, catalogue },
  }
}

export function rightsOn(row, p) {
  const mine = row.owner_sub === p.sub
  const shared = row.shared === 'everyone'
    || (row.shared === 'roles' && !!p.roleId && (row.shared_role_ids || []).includes(p.roleId))
  return {
    open: p.canManage || mine || shared || !!row.is_starter,
    // Someone who made a report and has since lost Use can still open it.
    edit: p.canManage || (mine && p.canUse),
    share: p.canManage,
  }
}

export const openTo = (tx, p) => (p.canManage
  ? tx`true`
  : tx`(r.owner_sub = ${p.sub} OR r.is_starter OR r.shared = 'everyone'
        OR (r.shared = 'roles' AND ${p.roleId}::uuid = ANY(r.shared_role_ids)))`)

export function runsFor(subjectKey, levels) {
  const s = CATALOGUE.subjects[subjectKey]
  if (!s || s.hidden) return { runs: false, needs: null }
  if (canReportOn(s, levels)) return { runs: true, needs: null }
  const label = MODULE_LABELS[s.module] || null
  // "Manage on Pepper": a subject that asks for more than View says so.
  if (!label || s.level === 'view') return { runs: false, needs: label }
  return { runs: false, needs: (s.level === 'manage' ? 'Manage' : 'Use') + ' on ' + label }
}

export function checkedSpec(raw, p, { strict = false } = {}) {
  const spec = normaliseReport(raw)
  const problems = reportProblems(spec)
  if (problems.length) throw new ReportError(problems)
  // What the catalogue says about it, as the person saving it. The day and
  // time zone only decide which dates a period means: any will do. `strict`
  // (saving a definition) refuses figures from another subject that would
  // be left out, instead of leaving them out with a note as a run does.
  const plan = compileReport(spec, {
    tenantId: p.tenantId,
    levels: p.levels,
    catalogue: p.catalogue,
    params: resolveParams(spec, {}),
    today: todayIn('Europe/London'),
    tz: 'Europe/London',
  }, { strictParts: strict })
  return { spec, notes: plan.notes }
}

// The venue ids a definition or a run names: the venues it asks for (their
// usual choice and the one given), and any filter on a venue itself.
function namedVenues(spec, params) {
  const ids = new Set()
  const add = v => {
    for (const x of [].concat(v ?? [])) if (typeof x === 'string' && UUID_RE.test(x)) ids.add(x.toLowerCase())
  }
  const byKey = new Map((spec?.params || []).map(x => [x.key, x]))
  for (const x of byKey.values()) if (x.type === 'venues') { add(x.default); add(params?.[x.key]) }
  const walk = list => {
    for (const f of list || []) {
      if (f.any) walk(f.any)
      else if (f.all) walk(f.all)
      else if (f.has) walk(f.where)
      else if (f.field === 'venue' || String(f.field || '').endsWith('.venue')) {
        add(f.value)
        if (f.param) { add(byKey.get(f.param)?.default); add(params?.[f.param]) }
      }
    }
  }
  walk(spec?.filters)
  for (const a of spec?.also || []) walk(a.filters)
  return [...ids]
}

/**
 * The venues a run picks, by id or by name (lower case): its venues choice as
 * resolved, not its usual one, and filters that ask for a venue. "Is not" picks
 * none. A training venue among them is in the report (services/training.js).
 */
export function pickedVenues(spec, params) {
  const out = new Set()
  const add = v => { for (const x of [].concat(v ?? [])) if (typeof x === 'string') out.add(x.toLowerCase()) }
  const types = new Map((spec.params || []).map(x => [x.key, x.type]))
  for (const [key, type] of types) if (type === 'venues' && Array.isArray(params?.[key])) add(params[key])
  const walk = list => {
    for (const f of list || []) {
      if (f.any || f.all) walk(f.any || f.all)
      else if (f.has) walk(f.not ? [] : f.where)
      else if (['is', 'in'].includes(f.op) && /(^|\.)venue(\.name)?$/.test(f.field || '') && types.get(f.param) !== 'venues') add(f.param ? params?.[f.param] : f.value)
    }
  }
  walk(spec.filters)
  for (const a of spec.also || []) walk(a.filters)
  return [...out]
}

/**
 * Refuse (404) a definition or a run that names another group's venue, as
 * every other route does for a venue id (middleware/venue.js). A report only
 * ever reads the group's own rows, so such an id would match nothing: this
 * keeps another group's ids out of saved definitions and run records. An id
 * that is no venue at all passes (a venue since deleted mustn't stop a save).
 */
export async function refuseOtherVenues(p, spec, params = {}) {
  const ids = namedVenues(spec, params)
  if (!ids.length) return
  // System mode: it has to see other groups' venues to refuse them.
  const [other] = await asSystem('only whether an id is another group\'s venue', () => systemSql`
    SELECT 1 FROM venues WHERE id = ANY(${ids}::uuid[]) AND tenant_id <> ${p.tenantId} LIMIT 1`)
  if (other) throw httpError(404, 'Venue not found')
}

/** Every venue of the group, the open ones first: a report can be about a venue that has closed. */
export function groupVenues(p) {
  return withTenant(p.tenantId, tx => tx`
    SELECT id, name, timezone, is_active, is_training FROM venues
     WHERE tenant_id = ${p.tenantId}
     ORDER BY is_active DESC, name, id`)
}

// What a run's record keeps of the choices it was run with: the period and
// the venues as they are; any other choice as a number or yes / no, never as
// typed words (a guest's name typed into a filter isn't copied into a record
// kept for a year).
function recordable(spec, params) {
  const out = {}
  for (const p of spec?.params || []) {
    const v = params?.[p.key]
    out[p.key] = p.type === 'value' && (typeof v === 'string' || Array.isArray(v)) ? { set: true } : v ?? null
  }
  return out
}

// A drill as where it went, without the values it held.
const drillRecord = steps => (steps || []).map(s => ({
  to: s.to === 'rows' ? 'rows' : rowId(s.to),
  at: (s.at || []).map(rowId),
  ...(s.to === 'rows' && s.value ? { value: s.value } : {}),
}))

/**
 * Record a run or a file. `run`: { kind: 'run' | 'export' | 'scheduled' |
 * 'emailed', format, saved (a reports row) | starter, name, spec, params,
 * drill, rows, ms, error, via, schedule_id, delivery }. `via` 'pepper': run
 * by Pepper's report tools (src/ai/tools/reports.js), which
 * limitPepperRuns() counts. 'scheduled' is a send by a schedule and
 * 'emailed' one made by hand (Email it now, migration 251), with what was
 * sent in `delivery` (src/reports/send.js). Never throws: a report that ran
 * is not failed by its record.
 */
export async function recordRun(p, run, log) {
  try {
    await withTenant(p.tenantId, tx => insertRun(tx, p, run))
  } catch (err) {
    log?.warn({ err }, 'A report run wasn\'t recorded')
  }
}

// The kinds of run report_runs holds (the CHECK of migration 251).
export const RUN_KINDS = ['run', 'export', 'scheduled', 'emailed', 'link']

/** recordRun()'s row, inside the caller's transaction; returns its id. Throws. */
export async function insertRun(tx, p, run) {
  const params = {
    params: recordable(run.spec, run.params),
    ...(run.drill?.length ? { drill: drillRecord(run.drill) } : {}),
    ...(run.via ? { via: run.via } : {}),
  }
  const [row] = await tx`
    INSERT INTO report_runs (tenant_id, report_id, starter_key, report_name, subject, kind, format,
                             user_sub, user_email, params, row_count, ms, error, schedule_id, delivery, link_id)
    VALUES (${p.tenantId}, ${run.saved?.id ?? null}, ${run.starter?.key ?? run.saved?.starter_key ?? null},
            ${String(run.name || '').slice(0, 120) || null}, ${run.spec?.subject ?? null},
            ${RUN_KINDS.includes(run.kind) ? run.kind : 'run'}, ${run.format ?? null},
            ${p.sub}, ${p.email}, ${tx.json(params)},
            ${Number.isFinite(run.rows) ? Math.round(run.rows) : null}, ${Number.isFinite(run.ms) ? Math.round(run.ms) : null},
            ${run.error ? String(run.error).slice(0, 300) : null},
            ${run.schedule_id ?? null}, ${run.delivery ? tx.json(run.delivery) : null}, ${run.link_id ?? null})
    RETURNING id`
  if (run.saved?.id && !run.error) {
    await tx`UPDATE reports SET last_run_at = now() WHERE tenant_id = ${p.tenantId} AND id = ${run.saved.id}`
  }
  return row.id
}

// How many reports Pepper may run for one person in a minute (docs/REPORTS.md
// 16): a chat that keeps calling run_report or ask_data stops here, not at
// the database. Counted from report_runs, which every API process writes (a
// count kept in memory would be each process's own).
export const PEPPER_RUNS_PER_MINUTE = 20
// The header Pepper's report tools send with a run (src/ai/tools/reports.js).
// Believed only beside the internal-call secret, which never leaves the
// server, so a browser can't mark its runs as Pepper's or dodge the limit.
// It lives in the core file src/middleware/via.js (the website records
// Pepper's publishes with it too); re-exported here for the reports' callers.
export { PEPPER_HEADER } from '../middleware/via.js'

export async function limitPepperRuns(p) {
  const [{ n }] = await withTenant(p.tenantId, tx => tx`
    SELECT count(*)::int AS n FROM report_runs
     WHERE tenant_id = ${p.tenantId} AND user_sub = ${p.sub}
       AND created_at > now() - interval '1 minute' AND params->>'via' = 'pepper'`)
  if (n >= PEPPER_RUNS_PER_MINUTE) {
    throw httpError(429, 'Pepper has run ' + PEPPER_RUNS_PER_MINUTE + ' reports for you in the last minute. Wait a moment, then ask again')
  }
}

export async function cleanUpReportRuns() {
  const rows = await systemSql`
    DELETE FROM report_runs WHERE created_at < now() - make_interval(days => ${KEEP_RUN_DAYS}) RETURNING 1`
  return { removed: rows.length }
}

/**
 * Hourly: print links (migration 244) a day after they ran out. A link holds
 * the choices made for the visit, typed words included, so it must not
 * outlive its use: making a new link clears a group's old ones, and this
 * clears those of a group that never prints again. The day is so a page
 * opened late says it has run out, not that it never was.
 */
export async function cleanUpPrintLinks() {
  const rows = await systemSql`
    DELETE FROM report_print_links WHERE expires_at < now() - interval '1 day' RETURNING 1`
  return { removed: rows.length }
}
