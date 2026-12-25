// src/pages/docs/testing-trends.jsx
// The Docs page's "Trends, the weekly mail and the fake clock" section (the
// testing area, docs/TESTING.md Part 1, wave 2): services/testingTrends.js and
// its route, the Trends tab, the weekly mail and its claim (migration 375),
// the Platform page's Scheduled tests card and its route, and the fake
// clock's workflow and result line; C4's flaky tests and tests that fail
// at a risky hour. Docs.jsx gathers every file in this folder (except
// parts.jsx) and shows them by order, then id.
import { H2, H3, P, Mono, Code, DataTable, InfoBox } from './parts.jsx'

export const id = 'testing-trends'
export const label = 'Trends and the weekly mail'
export const order = 474

const SHAPE = `GET /api/platform/testing/trends?days=30
{ window: { days: 30, from, to },
  tools: [{ id, name, every, runs, passed, failed, other, pass_rate,
            main: { runs, passed, failed, pass_rate },
            duration: { median_s, p90_s, runs },
            triggers: [{ trigger, runs, passed, failed }],
            days: [{ day: '2026-12-19', passed, failed }] }],
  ci: { parts: [{ name, runs, median_s, p90_s }], slowest },
  sim: { scenarios: [{ name, runs, latest_ms, median_ms, max_ms,
                       series: [{ at, p95_ms, ok }] }] },
  flaky: { built: true, from, to, kept_days: 30, total,
           tests: [{ file, suite, name, kind, line, same_commit, flips, failed,
                     last: { rule, error, failed: { run_id, run_number, attempt, at, sha, on_main },
                             passed: { ... } } }] },
  clock: { nights, tests: [{ file, suite, name, line, nights, last: { run_id, run_number, at },
                             moments: [{ id, label, at, nights }] }] },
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
        the Platform page&apos;s Scheduled tests card. It also adds the fake clock, weekly since 25
        Dec 2026 (nightly before). Nothing here calls GitHub: every figure is from the table.
      </P>

      <H3>The reader: services/testingTrends.js</H3>
      <P>
        <Mono>testingTrends({'{ days, from, to, now }'})</Mono> is the one reader, used by the
        route and by the weekly mail, so both give the same figures. The window is the last
        <Mono> days</Mono> (<Mono>WINDOWS</Mono>: 7, 30 or 90; <Mono>DEFAULT_DAYS</Mono> 30) to now,
        or <Mono>from</Mono> to <Mono>to</Mono> (the mail&apos;s week). A run counts in the window
        by <Mono>created_at</Mono>, only when it is finished and not a fork&apos;s. Each tool&apos;s
        counts and times are <Mono>toolFigures({'{ from, to }'})</Mono> in <Mono>testingRuns.js</Mono>,
        the one count the Tools tab&apos;s last 30 days reads too, and failed means
        <Mono> FAILED_STATUSES</Mono> there, the list <Mono>outcomeOf()</Mono> uses.
      </P>
      <DataTable
        head={['Figure', 'How it is worked out']}
        rows={[
          ['Pass rate', 'passed / (passed + failed), one decimal; failed is failed, timed_out and could_not_start. Cancelled and skipped runs count as runs (other) and stay out of the rate. Null with neither'],
          ['On main', 'The same over runs with ref main and a trigger that is not pull_request or pull_request_target (pushes, schedules, by hand)'],
          ['Duration', 'From started_at to finished_at of runs that passed or failed: Postgres\u2019s percentile_cont at 0.5 and 0.9, so a figure can fall between two runs'],
          ['Triggers', 'Runs per trigger, most first: what the weekly mail\u2019s Tools with a schedule reads'],
          ['Days', 'Passed and failed per UK day (created_at in Europe/London), for the strip'],
          ['CI\u2019s parts', 'Each job of a CI run (test_runs.jobs) that completed with success or failure, from its own started_at and completed_at (read only when both are ISO seconds): median and p90 per job name; slowest is the longest median'],
          ['Simulator', 'The p95_ms of each scenario in each run\u2019s result line (kind sim): latest, median (percentile(), interpolated as percentile_cont is) and highest, and the series with each run\u2019s time and whether that scenario passed'],
          ['Flaky', 'flakyTests(): the one rule, below. The window starts no earlier than KEEP_DAYS (30) ago, as the results per test are kept that long; kept_days says so'],
          ['Clock', 'clockTests(): every failing test named in the moments of the fake clock\u2019s finished runs on main (clockRunsOnMain() in testingResults.js, the WHERE latestClockRun() shares: schedule or workflow_dispatch, kind clock) in the window, with the moments and the runs it failed at (nights in the answer), the most first. A file that failed on loading at a moment is not listed here (outstanding 487); its file page names it'],
        ]}
      />

      <H3>Flaky tests: flakyTests()</H3>
      <P>
        One rule, read by the Trends tab and the weekly mail. It starts from the files and commits
        with a failing test (<Mono>test_failures</Mono>, status failed, not kind file, not a
        fork) in the window, reads every run of those files in the window and every run of those
        commits with <Mono>readFileRuns()</Mono> (<Mono>testingResults.js</Mono>), and decides
        each failed row&apos;s result in other runs with <Mono>resultsIn()</Mono>, the Tests
        tab&apos;s rule: a pass is a test with no row in a file that reported in full; a file cut
        short, a line that left rows out or a file that failed first is never a pass.
      </P>
      <DataTable
        head={['Rule', 'Counts when', 'Its limit']}
        rows={[
          ['same_commit', 'The test failed in one run or attempt and passed in another of the same sha (any branch, attempts of a re-run included: each attempt keeps its rows since migration 375)', 'A pull request run tests the merge of its head with the base at that moment, so two runs of one head sha can differ when main moved'],
          ['flip', 'The test failed in a run on main (its current attempt) and passed in the next run on main that reported its file, made within FLIP_DAYS (2: main has a full run once a week, time enough for a real fix), at another sha, with an equal non-null listed (the lister\u2019s test count at each commit)', 'No diff is read: a fix to the test\u2019s body or to the code it tests, adding or removing no test in the file, counts as a flip. Each row names both runs and the latest pair so a person can tell'],
        ]}
      />
      <P>
        A test that stays failing is never flaky. Each test gets <Mono>same_commit</Mono> (the
        commits that showed it), <Mono>flips</Mono>, <Mono>failed</Mono> (its failing runs and
        attempts) and <Mono>last</Mono> (the latest pair, with the rule and the error); the most
        counts first, at most <Mono>FLAKY_LIMIT</Mono> (100), with <Mono>total</Mono>. Both runs
        of a pair must be in the window. A loop test&apos;s name is its run name, and its link
        opens its file at <Mono>?test=</Mono> with that name.
      </P>

      <H3>Routes</H3>
      <P>
        Under <Mono>/api/platform/testing</Mono>, behind <Mono>requireAuth</Mono> and
        <Mono> requirePlatformAdmin</Mono>, system mode (platform tables, no tenant):
      </P>
      <DataTable
        head={['Route', 'Returns']}
        rows={[
          ['GET trends?days=', 'testingTrends() for 7, 30 or 90 days (default 30; anything else is a 400), with watch'],
          ['GET scheduled-tests', 'scheduledTests() (services/testingRuns.js): key_saved, and each tool with a schedule (every in tools.js: night or week, read from its workflow\u2019s cron by everyIn(); a tool that is a job of another\u2019s workflow has none) with its latest run that the schedule started in its last night or week (SCHEDULED_HOURS: 30 hours, or 7 days and 6 hours, since GitHub may start one late), shaped as the Runs tab\u2019s rows, or null'],
        ]}
      />
      <Code>{SHAPE}</Code>

      <H3>The pages</H3>
      <P>
        <Mono>admin/src/components/testing/TrendsTab.jsx</Mono> is the Testing page&apos;s tab at
        <Mono> /testing/trends</Mono> (the window in <Mono>?days=</Mono>; a refetch keeps the last
        figures, dimmed). Every figure is text in a table, and each day strip and sparkline has its
        words under it (the days with a failure; the first, lowest and latest p95); the pictures (a
        pass-rate meter, a day strip, CI&apos;s ranked bars, a sparkline per scenario) are drawn in
        SVG, one hue for passed and red only for failed, a day with a failure also marked under the
        strip&apos;s line. <Mono>Slots</Mono> (<Mono>charts.jsx</Mono>) shows a slot&apos;s tooltip on
        hover, on a tap (it stays until the chart loses focus: a finger&apos;s pointerleave does not
        hide it, and the focus that follows a tap shows the tapped slot, kept in a ref) and on
        keyboard focus (arrow keys move along a strip or a line); CI&apos;s bars have no tooltip,
        their figures being beside them. The day strip&apos;s slots are every London date from the
        window&apos;s start to its last moment (<Mono>windowDays()</Mono>, stepped at noon UTC). <Mono>ScheduledTestsCard.jsx</Mono> is listed public in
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
        Failing on main now reads <Mono>statesOnMain()</Mono> (<Mono>testingRuns.js</Mono>): each
        tool&apos;s state in <Mono>test_github.tool_states</Mono> as <Mono>changeNotices()</Mono>{' '}
        moves it with each run&apos;s claim, with the run that set it, so the weekly mail and the
        mail on a change never disagree. The subject adds &ldquo;: N tools failing on main&rdquo;.
        Migration 375 (<Mono>375_testing_trends.sql</Mono>) adds <Mono>weekly_week</Mono>,
        <Mono> weekly_claimed_at</Mono>, <Mono>weekly_claimed_by</Mono> (host and pid),
        <Mono> weekly_sent_at</Mono>, <Mono>weekly_sent_to</Mono> and <Mono>weekly_error</Mono>.
        A process that stops between the claim and the mail loses that week&apos;s mail rather
        than send it twice; a Monday the server is down all day is not caught up.
        <Mono> weeklyReport({'{ from, to }'})</Mono> builds the subject, the sections (The week,
        Nightly runs, Failing on main now with <Mono>failingLines()</Mono> and a link to each run,
        Slowest part of CI, Flaky tests: up to <Mono>FLAKY_IN_MAIL</Mono> (10) by
        <Mono> flakyLine()</Mono>, each linked by <Mono>testLink()</Mono> to the test&apos;s view
        (<Mono>shared/testing/links.js</Mono>, the pages&apos; own copy) on its own line, its words
        cut at a word by <Mono>linkText()</Mono>, and how many more) and the HTML, every text
        escaped, and
        <Mono> mailAdmins()</Mono> (<Mono>testingRuns.js</Mono>) sends it to every active platform
        admin with the platform&apos;s own mail credentials.
      </P>

      <H3>The fake clock: fake-clock.yml</H3>
      <P>
        The tool <Mono>fake-clock</Mono> (<Mono>testing/tools.js</Mono>, 60 minutes, mail on a
        change, every week) is <Mono>.github/workflows/fake-clock.yml</Mono>: on Sunday at 02:23
        UTC on main, and by hand with Run workflow (no input), the API tests at five moments
        (just after midnight UTC on 1 January, 03:30 before the trading day, Monday 00:05, just
        after the UK clocks go forward, and <Mono>bst-evening</Mono>: 23:30 UTC on Sunday 27 June
        2027, 00:30 on Monday in London) in four parts each, as a matrix with fail-fast off. Each
        job runs <Mono>fake-clock-sweep.sh</Mono> (skill macaroonie-ci-lessons) as root with
        libfaketime for node and a Postgres 16 cluster of its own started at the moment (its clock
        moved by <Mono>moved-clock.c</Mono>, compiled for the run: under libfaketime Postgres&apos;s own
        timers never fire, so a deadlock or a timeout waited for good), with
        <Mono> FAKE_CLOCK_JSONL</Mono> set, then <Mono>scripts/testing/tests-result.mjs</Mono> with
        <Mono> --moment-id</Mono>, <Mono>--moment-at</Mono>, <Mono>--moment-label</Mono> and
        <Mono> --part</Mono> prints one <Mono>tests</Mono> line that carries its moment. The matrix reaches the
        shell only through <Mono>env</Mono>; permissions are <Mono>contents: read</Mono>, with no
        secrets. A pull request that changes the workflow or its scripts runs only
        <Mono> fake-clock-selftest.sh</Mono>. A test or a file that takes over 15 minutes
        (<Mono>FAKE_CLOCK_LIMIT</Mono>, in seconds) is stopped and fails by name, and the files after it
        still run; Node counts it as cancelled, not failed, so the script asks for none of either.
      </P>
      <Code>{CLOCK}</Code>
      <P>
        The tool&apos;s result kind is <Mono>clock</Mono>: <Mono>testing/resultLine.js</Mono> reads each job&apos;s line and combines them per moment
        (<Mono>clockRunLine()</Mono>: &ldquo;5 moments: 4 passed, 03:30 had 1 failing test&rdquo;,
        or &ldquo;had 1 file failing outside its tests&rdquo;), and the run&apos;s page shows each
        moment (&ldquo;Clock set to 14 Jan 2027, 03:30 UTC&rdquo;, with London&apos;s time when it
        differs) with its failing tests and part. Each moment also keeps its skipped and to do
        tests (<Mono>skips</Mono>, 50 at most) and the files that did not simply pass
        (<Mono>files</Mono>: one that failed outside its tests, had a skip or to do, or whose line
        left rows out, with its counts; 50 at most, <Mono>files_total</Mono>), which the per-test
        moments read (Docs: Test results). Each kind has
        <Mono> line</Mono> for one result and <Mono>runLine</Mono> for the run&apos;s combined one.
      </P>

      <H3>Tests</H3>
      <P>
        <Mono>api/test/testing-trends.test.mjs</Mono>: the figures against numbers worked by hand
        (rates, medians and p90s, CI&apos;s parts, the simulator&apos;s scenarios, the window&apos;s
        edge), <Mono>weekDue()</Mono> in winter and in summer time, the weekly mail (no key, no
        runs, not due, two claims at once sending once, the next ticks skipped, its words and
        links, the next week), <Mono>scheduledTests()</Mono>, the routes&apos; windows and refusals
        (a tenant owner 403, signed out 401). The fake clock&apos;s line in
        <Mono> testing-runs.test.mjs</Mono>, <Mono>testing-runs-tools.test.mjs</Mono> and
        <Mono> scripts/testing/test/tests-result.test.mjs</Mono>. The flaky rule (both rules, a
        re-run&apos;s attempts, a test that stays failing, a file that changed between the runs)
        and <Mono>clockTests()</Mono> in <Mono>api/test/testing-history.test.mjs</Mono>. The stand-in&apos;s browser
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
