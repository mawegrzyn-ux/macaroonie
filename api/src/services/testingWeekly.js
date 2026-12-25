// src/services/testingWeekly.js
//
// The test platform's weekly mail (docs/TESTING.md Part 1, D6; wave 2): to
// every active platform admin on Monday morning, UK time, about the week
// that has just ended (Monday 00:00 to Monday 00:00, Europe/London). Sent
// through the same path as the mail on a change (testingRuns.js
// mailAdmins()), with the same figures as the Trends tab
// (testingTrends.js testingTrends()).
//
//   sendWeeklyReport({ log, now })   called by the test-runs job every minute
//     due       from Monday 07:00 to the end of Monday (UK); otherwise nothing
//     no key    nothing is claimed or sent while no GitHub key is saved
//     no runs   nor when no run of this repository was made that week
//     claim     the week is claimed on test_github's one row (migration 375):
//               UPDATE ... SET weekly_week = <its Monday> WHERE weekly_week
//               is older, so one API process of several, once, whatever the
//               restarts. A process that stops between the claim and the
//               mail loses that week's mail rather than send it twice.
//   weeklyReport({ from, to })       the mail's subject, HTML and lines
//
// What it says: the week's runs; the runs of the tools with a schedule (CI,
// the simulator, the fake clock) by how they started; what is failing on main now (each tool's
// state on main as the mail on a change keeps it), with up to five failing
// tests each; CI's slowest part; the week's flaky tests (C4,
// testingTrends.js flakyTests(), the Trends tab's rule), up to ten with a
// link to each; and a link to the Trends tab.

import os from 'node:os'
import { systemSql } from '../config/db.js'
import { officeOrigin } from './platformHost.js'
import { testingTrends } from './testingTrends.js'
import { mailAdmins, esc, failingLines, mailDay, statesOnMain } from './testingRuns.js'
import { githubState } from './testingKey.js'
import { toolById } from '../testing/tools.js'
import { testLink } from '../../../shared/testing/links.js'

export const TZ = 'Europe/London'
export const SEND_HOUR = 7
const ME = os.hostname() + ':' + process.pid

/** How a run started, in the mail's words. */
const STARTED = {
  schedule: 'on the schedule',
  workflow_dispatch: 'started by hand',
  push: 'on a push',
  pull_request: 'on pull requests',
  pull_request_target: 'on pull requests',
}
const startedWord = t => STARTED[t] || (t ? 'by ' + String(t).replace(/_/g, ' ') : 'started some other way')

const plural = (n, one, many = one + 's') => n + ' ' + (n === 1 ? one : many)

/** "6 min 12 s", "48 s", "1 h 3 min". */
export function durationWords(s) {
  if (s == null) return 'not known'
  const n = Math.max(0, Math.round(Number(s)))
  if (n < 60) return n + ' s'
  const m = Math.floor(n / 60)
  if (m < 60) return m + ' min ' + (n % 60) + ' s'
  return Math.floor(m / 60) + ' h ' + (m % 60) + ' min'
}

/**
 * The week a Monday reports and whether now is its time: the Monday before
 * this week's (UK midnight) to this week's, and due from 07:00 to the end
 * of this Monday, UK time (summer time or not).
 */
export async function weekDue(now = new Date()) {
  const [w] = await systemSql`
    WITH l AS (SELECT (${now}::timestamptz AT TIME ZONE ${TZ}) AS local)
    SELECT (date_trunc('week', local)::date - 7)::text AS week,
      ((date_trunc('week', local) - interval '7 days') AT TIME ZONE ${TZ}) AS from_at,
      (date_trunc('week', local) AT TIME ZONE ${TZ}) AS to_at,
      (local >= date_trunc('week', local) + make_interval(hours => ${SEND_HOUR})
        AND local < date_trunc('week', local) + interval '1 day') AS due
    FROM l`
  return { week: w.week, from: new Date(w.from_at).toISOString(), to: new Date(w.to_at).toISOString(), due: w.due }
}

/** How many flaky tests the mail names; the rest are counted. */
const FLAKY_IN_MAIL = 10

/** A flaky test in the mail: its name, file and why it counts. */
function flakyLine(t) {
  const why = [
    t.same_commit ? 'failed and passed on the same commit' + (t.same_commit > 1 ? ' (' + t.same_commit + ' commits)' : '') : null,
    t.flips ? 'failed on main, then passed on the next run with its file unchanged' + (t.flips > 1 ? ' (' + plural(t.flips, 'time') + ')' : '') : null,
  ].filter(Boolean).join('; ')
  return t.name + ' (' + t.file + '): ' + why + '.'
}

/** A link's words: up to `max` characters, cut at a word with an ellipsis. */
export function linkText(text, max = 80) {
  const t = String(text || '').trim()
  if (t.length <= max) return t
  const cut = t.slice(0, max - 1)
  const space = cut.lastIndexOf(' ')
  return (space > max / 2 ? cut.slice(0, space) : cut).replace(/[\s,;:.]+$/, '') + '\u2026'
}

/** Each tool's runs by how they started: "7 runs on the schedule (6 passed, 1 failed)". */
function triggerLine(g) {
  const other = g.runs - g.passed - g.failed
  const parts = [g.passed + ' passed', g.failed + ' failed', other ? other + ' other' : null].filter(Boolean)
  return plural(g.runs, 'run') + ' ' + startedWord(g.trigger) + ' (' + parts.join(', ') + ')'
}

/** The mail for one week: its subject, HTML and the sections as plain lines. */
export async function weeklyReport({ from, to }) {
  const trends = await testingTrends({ from, to })
  const all = trends.tools.reduce((n, t) => ({ runs: n.runs + t.runs, passed: n.passed + t.passed, failed: n.failed + t.failed }), { runs: 0, passed: 0, failed: 0 })
  const lastDay = new Date(new Date(to).getTime() - 1)
  const heading = 'The test platform\'s week: ' + mailDay(from) + ' to ' + mailDay(lastDay) + '.'

  const sections = []
  sections.push({
    title: 'The week',
    lines: [all.runs
      ? plural(all.runs, 'run') + ' finished: ' + all.passed + ' passed, ' + all.failed + ' failed'
        + (all.runs - all.passed - all.failed ? ', ' + (all.runs - all.passed - all.failed) + ' cancelled or skipped' : '') + '.'
      : 'No run finished this week.'],
  })

  sections.push({
    title: 'Tools with a schedule',
    lines: trends.tools.filter(t => t.every).map(t => t.name + ': '
      + (t.triggers.length ? t.triggers.map(triggerLine).join('; ') + '.' : 'no run this week.')),
  })

  // What is failing on main now: each tool's state on main as the mail on a
  // change keeps it (testingRuns.js statesOnMain()), so the two mails agree.
  const states = await statesOnMain()
  const failing = states.filter(st => st.state === 'failed')
  sections.push({
    title: 'Failing on main now',
    lines: failing.length
      ? failing.flatMap(st => [
        toolById(st.tool).name + ': ' + (st.run?.result_line || 'failed') + (st.run ? ' (run of ' + mailDay(st.run.created_at) + ').' : '.'),
        ...failingLines(st.run?.result).map(l => '  ' + l),
      ])
      : [states.length ? 'Nothing: every tool\'s latest run on main passed.' : 'Nothing has run on main yet.'],
    links: failing.filter(st => st.run).map(st => ({ text: toolById(st.tool).name + '\'s run', href: officeOrigin() + '/testing/runs/' + st.run.id })),
  })

  const s = trends.ci.slowest
  sections.push({
    title: 'Slowest part of CI',
    lines: [s
      ? s.name + ': ' + durationWords(s.median_s) + ' in the middle run, ' + durationWords(s.p90_s) + ' at the 90th percentile, over ' + plural(s.runs, 'run') + '.'
      : 'No CI run finished this week.'],
  })

  const flaky = trends.flaky.tests.slice(0, FLAKY_IN_MAIL)
  sections.push({
    title: 'Flaky tests',
    lines: flaky.length
      ? [
        ...flaky.map(flakyLine),
        ...(trends.flaky.total > flaky.length ? [(trends.flaky.total - flaky.length) + ' more on the Trends tab.'] : []),
      ]
      : ['None this week: no test both failed and passed with nothing changed.'],
    // Each flaky test's link on its own line, under the lines that explain them.
    links: flaky.filter(t => t.suite).map(t => ({ text: linkText(t.name), href: officeOrigin() + testLink(t.suite, t.file, t) })),
    linksapart: true,
  })

  const failingCount = failing.length
  const subject = 'Testing, week of ' + mailDay(from) + (failingCount ? ': ' + plural(failingCount, 'tool') + ' failing on main' : '')
  const trendsLink = { text: 'Open the Trends tab', href: officeOrigin() + '/testing/trends' }
  return { subject, heading, sections, link: trendsLink, html: reportHtml(heading, sections, trendsLink), runs: all.runs }
}

/** The mail's body: a heading, each section with its lines and links, every text escaped. */
function reportHtml(heading, sections, link) {
  return '<div style="font-family:system-ui,sans-serif;font-size:15px;line-height:1.5;color:#111827">'
    + '<p><strong>' + esc(heading) + '</strong></p>'
    + sections.map(sec => '<p style="margin:16px 0 4px"><strong>' + esc(sec.title) + '</strong></p>'
      + sec.lines.map(l => /^ {2}/.test(l)
        ? '<p style="margin:0 0 0 16px;color:#374151">' + esc(l.trim()) + '</p>'
        : '<p style="margin:0">' + esc(l) + '</p>').join('')
      + (!sec.links?.length ? ''
        : sec.linksapart ? sec.links.map(l => '<p style="margin:4px 0 0"><a href="' + esc(l.href) + '">' + esc(l.text) + '</a></p>').join('')
          : '<p style="margin:4px 0 0">' + sec.links.map(l => '<a href="' + esc(l.href) + '">' + esc(l.text) + '</a>').join(' &middot; ') + '</p>'))
      .join('')
    + '<p style="margin-top:16px"><a href="' + esc(link.href) + '">' + esc(link.text) + '</a></p>'
    + '<p style="color:#6b7280;font-size:13px">Sent by the Testing page to platform admins every Monday morning, for the week before.</p></div>'
}

/** One tick of the test-runs job: the weekly mail when it is due, once. */
export async function sendWeeklyReport({ log = null, now = new Date() } = {}) {
  const w = await weekDue(now)
  if (!w.due) return { skipped: 'not-due' }
  const [key] = await systemSql`SELECT 1 FROM platform_secrets WHERE name = 'github_read_key'`
  if (!key) return { skipped: 'no-key' }
  await githubState() // the one row (the test seed empties the table)
  const [g] = await systemSql`SELECT weekly_week::text AS week FROM test_github WHERE id = 1`
  if (g?.week && g.week >= w.week) return { skipped: 'sent', week: w.week }
  const [{ n }] = await systemSql`
    SELECT count(*)::int AS n FROM test_runs WHERE NOT fork AND created_at >= ${w.from} AND created_at < ${w.to}`
  if (!n) return { skipped: 'no-runs', week: w.week }

  const [won] = await systemSql`
    UPDATE test_github SET weekly_week = ${w.week}::date, weekly_claimed_at = now(), weekly_claimed_by = ${ME},
      weekly_sent_at = NULL, weekly_sent_to = NULL, weekly_error = NULL
    WHERE id = 1 AND (weekly_week IS NULL OR weekly_week < ${w.week}::date)
    RETURNING id`
  if (!won) return { skipped: 'sent', week: w.week }

  try {
    const report = await weeklyReport(w)
    const sent = await mailAdmins(report.subject, report.html, log)
    await systemSql`UPDATE test_github SET weekly_sent_at = CASE WHEN ${sent} > 0 THEN now() END, weekly_sent_to = ${sent} WHERE id = 1 AND weekly_week = ${w.week}::date`
    log?.info?.({ week: w.week, sent }, 'Testing weekly mail sent')
    return { sent, week: w.week }
  } catch (err) {
    const error = String(err?.message || err).slice(0, 500)
    await systemSql`UPDATE test_github SET weekly_error = ${error} WHERE id = 1 AND weekly_week = ${w.week}::date`.catch(() => {})
    return { error, week: w.week }
  }
}
