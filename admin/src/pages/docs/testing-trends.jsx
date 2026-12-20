// src/pages/docs/testing-trends.jsx
// The Docs page's "Trends, the weekly mail and the fake clock" section (the
// testing area, docs/TESTING.md Part 1, wave 2): services/testingTrends.js and
// its route, the Trends tab, the weekly mail and its claim (migration 375),
// the Platform page's Tests last night card and its route, and the fake
// clock's workflow and result line. Docs.jsx gathers every file in this
// folder (except parts.jsx) and shows them by order, then id.
import { H2, H3, P, Mono, Code, DataTable, InfoBox } from './parts.jsx'

export const id = 'testing-trends'
export const label = 'Trends and the weekly mail'
export const order = 474

const SHAPE = `GET /api/platform/testing/trends?days=30
{ window: { days: 30, from, to },
  tools: [{ id, name, scheduled, runs, passed, failed, other, pass_rate,
            main: { runs, passed, failed, pass_rate },
            duration: { median_s, p90_s, runs },
            triggers: [{ trigger, runs, passed, failed }],
            days: [{ day: '2026-12-19', passed, failed }] }],
  ci: { parts: [{ name, runs, median_s, p90_s }], slowest },
  sim: { scenarios: [{ name, runs, latest_ms, median_ms, max_ms,
                       series: [{ at, p95_ms, ok }] }] },
  flaky: { built: false, tests: [] },
  watch }`

const CLAIM = `UPDATE test_github SET weekly_week = <last week's Monday>, weekly_claimed_at = now(), ...
WHERE id = 1 AND (weekly_week IS NULL OR weekly_week < <last week's Monday>)
RETURNING id          -- a row back: this process sends; none: someone did`

const CLOCK = `TESTPLAT-RESULT {"kind":"tests","v":1,"step":"clock-early-2","sha":"...",
  "moment":{"id":"early","at":"2027-01-14 03:30:00","label":"03:30","part":2,"parts":4},
  "counts":{...},"files":[...],"failures":[...]}`

export function Section() {
  return (
    <section id="testing-trends" data-doc="">
      <H2>Trends and the weekly mail</H2>
      <P>
        Wave 2 of the test platform reads the runs that wave 1 records (<Mono>test_runs</Mono>)
        over a window: the Testing page&apos;s Trends tab, the Monday mail to platform admins and
        the Platform page&apos;s Tests last night card. It also adds the fake clock as a nightly
        tool. Nothing here calls GitHub: every figure is from the table.
      </P>

      <H3>The reader: services/testingTrends.js</H3>
      <P>
        <Mono>testingTrends({'{ days, from, to, now }'})</Mono> is the one reader, used by the
        route and by the weekly mail, so both give the same figures. The window is the last
        <Mono> days</Mono> (<Mono>WINDOWS</Mono>: 7, 30 or 90; <Mono>DEFAULT_DAYS</Mono> 30) to now,
        or <Mono>from</Mono> to <Mono>to</Mono> (the mail&apos;s week). A run counts in the window
        by <Mono>created_at</Mono>, only when it is finished and not a fork&apos;s.
      </P>
      <DataTable
        head={['Figure', 'How it is worked out']}
        rows={[
          ['Pass rate', 'passed / (passed + failed), one decimal; failed is failed, timed_out and could_not_start. Cancelled and skipped runs count as runs (other) and stay out of the rate. Null with neither'],
          ['On main', 'The same over runs with ref main and a trigger that is not pull_request or pull_request_target (pushes, schedules, by hand)'],
          ['Duration', 'From started_at to finished_at of runs that passed or failed: Postgres\u2019s percentile_cont at 0.5 and 0.9, so a figure can fall between two runs'],
          ['Triggers', 'Runs per trigger, most first: what the weekly mail\u2019s Nightly runs reads'],
          ['Days', 'Passed and failed per UK day (created_at in Europe/London), for the strip'],
          ['CI\u2019s parts', 'Each job of a CI run (test_runs.jobs) that completed with success or failure, from its own started_at and completed_at (read only when both are ISO seconds): median and p90 per job name; slowest is the longest median'],
          ['Simulator', 'The p95_ms of each scenario in each run\u2019s result line (kind sim): latest, median (percentile(), interpolated as percentile_cont is) and highest, and the series with each run\u2019s time and whether that scenario passed'],
          ['Flaky', '{ built: false, tests: [] }: C4 fills it from the results per test (docs/TESTING.md Part 2)'],
        ]}
      />

      <H3>Routes</H3>
      <P>
        Under <Mono>/api/platform/testing</Mono>, behind <Mono>requireAuth</Mono> and
        <Mono> requirePlatformAdmin</Mono>, system mode (platform tables, no tenant):
      </P>
      <DataTable
        head={['Route', 'Returns']}
        rows={[
          ['GET trends?days=', 'testingTrends() for 7, 30 or 90 days (default 30; anything else is a 400), with watch'],
          ['GET last-night', 'lastNight() (services/testingRuns.js): key_saved, since, and each tool marked scheduled in tools.js with its latest run that the schedule started in the last 30 hours (LAST_NIGHT_HOURS: GitHub may start a nightly run late), shaped as the Runs tab\u2019s rows, or null'],
        ]}
      />
      <Code>{SHAPE}</Code>

      <H3>The pages</H3>
      <P>
        <Mono>admin/src/components/testing/TrendsTab.jsx</Mono> is the Testing page&apos;s tab at
        <Mono> /testing/trends</Mono> (the window in <Mono>?days=</Mono>; a refetch keeps the last
        figures, dimmed). Every figure is text in a table; the pictures (a pass-rate meter, a day
        strip, CI&apos;s ranked bars, a sparkline per scenario) are drawn in SVG, one hue for
        passed and red only for failed, with a tooltip on hover and on keyboard focus (arrow keys
        move along a strip or a line). <Mono>TestsLastNightCard.jsx</Mono> is listed public in
        <Mono> areas.json</Mono> so core&apos;s <Mono>pages/Platform.jsx</Mono> can show it on its
        Services tab (<Mono>/platform?tab=services</Mono>); it is loaded with
        <Mono> React.lazy</Mono> to keep it out of the main bundle. A run opened from it comes
        back to that tab (<Mono>RunView</Mono>&apos;s back link takes a
        <Mono> /platform?tab=</Mono> address as well as a <Mono>/testing/</Mono> one).
      </P>

      <H3>The weekly mail: services/testingWeekly.js</H3>
      <P>
        The test-runs job calls <Mono>sendWeeklyReport()</Mono> on every tick, after
        <Mono> pollRuns()</Mono>; its error is logged, never thrown. <Mono>weekDue()</Mono> works
        out, in Postgres, the week (the Monday before this week&apos;s, Europe/London, to this
        week&apos;s Monday) and whether now is due: from 07:00 (<Mono>SEND_HOUR</Mono>) to the end
        of Monday, UK time, in summer time too. Not due, no key saved, already claimed, or no run
        of this repository made that week: it returns without writing. Otherwise it claims the
        week on <Mono>test_github</Mono>&apos;s one row and only the process that gets the row back
        sends:
      </P>
      <Code>{CLAIM}</Code>
      <P>
        Migration 375 (<Mono>375_testing_trends.sql</Mono>) adds <Mono>weekly_week</Mono>,
        <Mono> weekly_claimed_at</Mono>, <Mono>weekly_claimed_by</Mono> (host and pid),
        <Mono> weekly_sent_at</Mono>, <Mono>weekly_sent_to</Mono> and <Mono>weekly_error</Mono>.
        A process that stops between the claim and the mail loses that week&apos;s mail rather
        than send it twice; a Monday the server is down all day is not caught up.
        <Mono> weeklyReport({'{ from, to }'})</Mono> builds the subject, the sections (The week,
        Nightly runs, Failing on main now with <Mono>failingLines()</Mono> and a link to each run,
        Slowest part of CI, Flaky tests) and the HTML, every text escaped, and
        <Mono> mailAdmins()</Mono> (<Mono>testingRuns.js</Mono>) sends it to every active platform
        admin with the platform&apos;s own mail credentials.
      </P>

      <H3>The fake clock: fake-clock.yml</H3>
      <P>
        The tool <Mono>fake-clock</Mono> (<Mono>testing/tools.js</Mono>, 60 minutes, mail on a
        change, scheduled) is <Mono>.github/workflows/fake-clock.yml</Mono>: every night at 02:23
        UTC on main, and by hand with Run workflow (no input), the API tests at four moments
        (just after midnight UTC on 1 January, 03:30 before the trading day, Monday 00:05, just
        after the UK clocks go forward) in four parts each, as a matrix with fail-fast off. Each
        job runs <Mono>fake-clock-sweep.sh</Mono> (skill macaroonie-ci-lessons) as root with
        libfaketime and a Postgres 16 cluster of its own started at the moment, with
        <Mono> FAKE_CLOCK_JSONL</Mono> set, then <Mono>scripts/testing/tests-result.mjs</Mono> with
        <Mono> --moment-id</Mono>, <Mono>--moment-at</Mono>, <Mono>--moment-label</Mono> and
        <Mono> --part</Mono> prints one <Mono>tests</Mono> line that carries its moment. The matrix reaches the
        shell only through <Mono>env</Mono>; permissions are <Mono>contents: read</Mono>, with no
        secrets. A pull request that changes the workflow or its scripts runs only
        <Mono> fake-clock-selftest.sh</Mono>.
      </P>
      <Code>{CLOCK}</Code>
      <P>
        The tool&apos;s result kind is <Mono>clock</Mono>: <Mono>testing/resultLine.js</Mono> reads each job&apos;s line and combines them per moment
        (<Mono>clockRunLine()</Mono>: &ldquo;4 moments: 3 passed, 03:30 had 1 failing&rdquo;), and
        the run&apos;s page shows each moment with its failing tests and part. Each kind has
        <Mono> line</Mono> for one result and <Mono>runLine</Mono> for the run&apos;s combined one.
      </P>

      <H3>Tests</H3>
      <P>
        <Mono>api/test/testing-trends.test.mjs</Mono>: the figures against numbers worked by hand
        (rates, medians and p90s, CI&apos;s parts, the simulator&apos;s scenarios, the window&apos;s
        edge), <Mono>weekDue()</Mono> in winter and in summer time, the weekly mail (no key, no
        runs, not due, two claims at once sending once, the next ticks skipped, its words and
        links, the next week), <Mono>lastNight()</Mono>, the routes&apos; windows and refusals
        (a tenant owner 403, signed out 401). The fake clock&apos;s line in
        <Mono> testing-runs.test.mjs</Mono>, <Mono>testing-runs-tools.test.mjs</Mono> and
        <Mono> scripts/testing/test/tests-result.test.mjs</Mono>. The stand-in&apos;s browser
        scenario (<Mono>scripts/testing/github-standin.mjs</Mono>) adds a month of CI runs with
        their jobs, six nights of the simulator and two of the fake clock, for the browser check.
      </P>
      <InfoBox type="info">
        The fake clock&apos;s workflow has been run here only as its steps (the self-test and one
        moment); its first runs on GitHub are the proof.
      </InfoBox>
    </section>
  )
}
