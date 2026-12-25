// src/pages/help/testing-trends.jsx
// The Help page's "Testing: trends, the weekly mail and the fake clock"
// section: the Testing page's Trends tab, the Monday mail, the fake clock
// tool and the Scheduled tests card on Platform's Services tab, for
// platform admins (docs/TESTING.md, wave 2), with the flaky tests and the
// tests that fail at a risky hour (C4). Help.jsx gathers every file in
// this folder (except parts.jsx) and shows them by order, then id.
import { H2, H3, P, Mono, InfoBox, DataTable } from './parts.jsx'

export const id = 'testing-trends'
export const label = 'Testing: trends and the weekly mail (platform admins)'
export const order = 537

export function Section() {
  return (
    <section id="testing-trends" data-help="">
      <H2>Testing: trends and the weekly mail (platform admins)</H2>
      <P>
        The Testing page&apos;s <strong>Trends</strong> tab shows how the test tools have done over
        the last 7, 30 or 90 days: how often each passed, how long they took, which part of CI is
        the slowest, and how fast the simulator&apos;s venue answered. The same figures go to every
        platform admin by mail each Monday morning. Only platform admins see either. Nothing here
        starts a run: the figures come from the runs the page has already recorded from GitHub.
      </P>

      <H3>Trends</H3>
      <P>
        Pick <strong>Last 7 days</strong>, <strong>Last 30 days</strong> (where it opens) or
        <strong> Last 90 days</strong> at the top; the choice is kept in the page&apos;s address,
        so a link opens on the same window. Beside it is how many runs finished in the window, and
        how many of them passed and failed. The figures are in the tables as text, and each strip of
        days and each line has its words under it (the days with a failure; the first, lowest and
        latest p95), so the bars and lines only add a picture. Tap a day or a point to see its own
        figures in a box, which stays until you tap elsewhere; with a mouse, point at it; with the
        keyboard, move to the chart and along it with the arrow keys.
      </P>
      <DataTable
        head={['Card', 'What it shows']}
        rows={[
          ['Pass rate and time, by tool', 'One row per tool: its runs, its pass rate (runs that passed out of the runs that passed or failed), the same on main only, how long a run takes (the median: half the runs took less; and the 90th percentile: nine in ten took less), and a strip with a bar for each day it ran, blue for passed and red for failed, a day with a failure also marked under the line, and the days with a failure in words under it. Tap a tool to see its runs. The tools with a schedule say how often it runs them: Every night (the simulator) or Every week (CI on main, the fake clock).'],
          ['CI\u2019s parts, slowest first', 'Each job of CI with its median time as a bar, its 90th percentile and how many runs it is counted from. The top one, marked Slowest, is the one to split or speed up first.'],
          ['Simulator: response time by scenario', 'For each scenario the simulator runs every night: its runs, its Latest p95 (95 requests in 100 were answered faster than this), its Median p95 and its Highest p95, and a line of each night\u2019s value with the latest marked, with the first, lowest and latest in words under it.'],
          ['Flaky tests', 'Each test that failed and passed with nothing changed (see Flaky tests below), the most often first: how it counts, how many runs it failed in, and the runs of its latest failure and pass. Tap a test to open it on its file\u2019s page.'],
          ['Tests that fail at a risky hour', 'Each test that failed at one of the fake clock\u2019s moments on main (see The fake clock below), the most runs first: the moments it failed at with how many runs, how many of the window\u2019s fake-clock runs it failed in, and its latest one.'],
        ]}
      />
      <P>
        Cancelled and skipped runs are counted as runs but not in the pass rate, and runs from
        someone else&apos;s copy of the repository (forks) are left out. <strong>On main</strong>{' '}
        means the runs on main itself (a deploy, a schedule, or one started by hand), never pull requests. A tool with no run in the
        window says <strong>No result</strong>. The Tools tab&apos;s <strong>Last 30 days</strong>{' '}
        counts the same way, so it matches this tab&apos;s 30 days.
      </P>

      <H3>Flaky tests</H3>
      <P>
        A flaky test is one that failed and then passed when nothing had changed. The tab counts
        two kinds, from each test&apos;s own results:
      </P>
      <DataTable
        head={['How', 'What counts']}
        rows={[
          ['Failed and passed on the same commit', 'The test failed in one run or attempt and passed in another of the very same commit: a re-run of a failed run on GitHub, or another run of the same commit. Each attempt of a run keeps its own results. A pull request\u2019s run tests its commit merged with main as main was then, so two of its runs can differ when main moved between them.'],
          ['Failed on main, then passed with its file unchanged', 'The test failed in a run on main, and the next run on main that ran its file, made within two days, passed it, at a later commit where the file held the same tests. Main has a full CI run only once a week, and a week is long enough for a real fix, so a pass the next week does not count. The page does not read what changed in the commit, so a fix to the test or to the code it tests, with no test added or taken out, counts too: the row names both runs, so you can open them and tell.'],
        ]}
      />
      <P>
        Each test&apos;s results are kept 30 days, so in <strong>Last 90 days</strong> the card
        counts only the last 30 and says so. A test that keeps failing is not flaky: it shows as
        failing on the Tests tab. Runs from forks are left out. At most 100 tests are listed, with
        how many there were in all.
      </P>

      <H3>The weekly mail</H3>
      <P>
        Every Monday from 07:00 UK time, every platform admin is mailed about the week that has
        just ended (Monday to Sunday, UK time). It is sent once, however many times the server
        restarts. It is not sent while no GitHub key is saved, nor for a week in which no run was
        recorded.
      </P>
      <DataTable
        head={['Part', 'What it says']}
        rows={[
          ['The week', 'How many runs finished, and how many passed and failed'],
          ['Tools with a schedule', 'CI\u2019s, the simulator\u2019s and the fake clock\u2019s runs that week, by how they started (on the schedule, by hand, on pull requests), with how many passed and failed'],
          ['Failing on main now', 'Each tool that is failing on main, as the mail on a change keeps it (the one sent when a tool starts failing and when it passes again), with its run\u2019s result and up to five failing tests, and a link to that run'],
          ['Slowest part of CI', 'The part of CI with the longest median time that week'],
          ['Flaky tests', 'The week\u2019s flaky tests by the same rule as the Trends tab, up to ten with how each counts, then a link to each test on its own line (a long name is cut at a word); or that there were none'],
        ]}
      />
      <P>
        The subject is &ldquo;Testing, week of 14 Dec 2026&rdquo;, with &ldquo;: 2 tools failing
        on main&rdquo; added when something is failing. The mail ends with a link to the Trends tab.
      </P>
      <P>To follow a flaky test from the mail:</P>
      <ol className="list-decimal ml-5 space-y-2 text-sm text-muted-foreground mb-4">
        <li>Tap the test&apos;s link in the mail, or open the Testing page&apos;s <strong>Trends</strong> tab and find it under <strong>Flaky tests</strong>.</li>
        <li>Tap the test&apos;s name: its file opens on the Tests tab with the test&apos;s own view open.</li>
        <li>In <strong>This test over time</strong>, tap a red result on the strip (or open <strong>Each of the 30 runs as a list</strong>) to pick the run it failed in.</li>
        <li>Tap <strong>Open run</strong> to see that run&apos;s failing tests and its log.</li>
      </ol>
      <InfoBox type="info">
        If the server is down for the whole of Monday, that week&apos;s mail is not sent later.
        The Trends tab always has the same figures.
      </InfoBox>

      <H3>The fake clock</H3>
      <P>
        Some tests pass during the day and fail at night, because they read the clock. The
        <strong> Fake clock</strong> tool runs every Sunday at about 02:23 (UTC) on main, and can be
        started by hand from its workflow page on GitHub. It runs the API tests five times, each
        time with the clock set to one of the moments where such tests break:
      </P>
      <DataTable
        head={['Moment', 'Why that hour']}
        rows={[
          ['After midnight', 'Just after midnight on 1 January: a new day, month and year at once'],
          ['03:30', 'Before the trading day starts, when the day a sale belongs to is still yesterday'],
          ['Monday 00:05', 'A new week'],
          ['Clock change', 'Just after the UK clocks go forward in March'],
          ['Summer 23:30', '23:30 UTC on a summer Sunday, which is already 00:30 on Monday in London: London\u2019s day and week have turned while UTC\u2019s have not'],
        ]}
      />
      <P>To start it by hand (after a change to dates or times, say):</P>
      <ol className="list-decimal ml-5 space-y-2 text-sm text-muted-foreground mb-4">
        <li>Open the Testing page&apos;s <strong>Tools</strong> tab.</li>
        <li>On the <strong>Fake clock</strong> card, open its workflow on GitHub.</li>
        <li>Press <strong>Run workflow</strong>, choose the branch (main to update the tests&apos; moments) and confirm. It takes no other input.</li>
        <li>Its run shows on the Runs tab within a minute or two, and its result when it finishes.</li>
      </ol>
      <P>
        Each moment runs in four parts. Its run says how many moments passed, for example
        &ldquo;5 moments: 4 passed, 03:30 had 1 failing test&rdquo;, and the run&apos;s page lists
        each moment (&ldquo;Clock set to 14 Jan 2027, 03:30 UTC&rdquo;) with its failing tests and
        the part they were in. It is mailed like any other tool:
        once when it starts failing on main, and once when it passes again. A pull request that
        changes the fake clock&apos;s own set-up runs only a short self-test of it. A test file that
        takes over 15 minutes is stopped and listed as failed, with &ldquo;test timed out&rdquo;.
      </P>
      <P>
        A test&apos;s own view on the Tests tab says how it did at each moment in the latest
        fake-clock run on main (the weekly one, or one started by hand with Run workflow):
        <strong> Passed</strong>, <strong>Failed</strong> with its error, <strong>Skipped</strong>{' '}
        with its reason, <strong>Did not run</strong> when the file failed on loading at that
        moment (with the file&apos;s error), <strong>Not known</strong>, or <strong>Not in the file
        yet</strong> when the run was before the test was written. Its row says{' '}
        <strong>Failed at 03:30 on the fake clock</strong> when it failed at one, and{' '}
        <strong>Did not run at</strong> a moment when its file failed there; the file&apos;s facts
        list those moments with the error. On Trends, <strong>Tests that fail at a risky
        hour</strong> lists the tests that failed at a moment in the window. A moment names its
        first 20 failing tests: when more failed, or a part stopped before it reported, the test
        view says the moment is <strong>Not known</strong> for the tests it did not name. Only the
        API tests run on the fake clock (all but the cross-tenant sweep), so other tests show no
        moments.
      </P>

      <H3>Scheduled tests on the Platform page</H3>
      <P>
        Platform&apos;s <strong>Services</strong> tab has a <strong>Scheduled tests</strong> card:
        each tool that GitHub runs on a schedule (the simulator every night; CI on main and the
        fake clock every week, on Sunday), how its latest scheduled run went, and a link to it. A
        tool whose schedule started nothing says <strong>No run last night</strong> or
        <strong> No run in the last week</strong>; with no GitHub key saved, the card says so.
        <strong> Open Testing</strong> goes to the Testing page.
      </P>
      <P>
        Links: <Mono>/testing/trends</Mono>, with the window, for example
        <Mono> /testing/trends?days=7</Mono>.
      </P>
    </section>
  )
}
