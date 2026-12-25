// src/pages/help/testing.jsx
// The Help page's "Testing" section: the Testing page's Tests tab, for
// platform admins (docs/TESTING.md Part 2, steps C1 and C2: the list, and
// each test's last result on main). Help.jsx gathers every
// file in this folder (except parts.jsx) and shows them by order, then id.
import { H2, H3, P, Mono, InfoBox, DataTable } from './parts.jsx'

export const id = 'testing'
export const label = 'Testing (platform admins)'
export const order = 535

export function Section() {
  return (
    <section id="testing" data-help="">
      <H2>Testing (platform admins)</H2>
      <P>
        The <strong>Testing</strong> page&apos;s <strong>Tests</strong> tab lists every test and
        check Macaroonie has: the automated tests, the other checks the pipeline runs, the tools
        people run by hand, the test tools in the office and the manual checks done by hand.
        Only platform admins see it. Open <strong>Testing</strong> from the menu&apos;s Platform
        list, or search for it, and tap <strong>Tests</strong>; the page opens on its
        <strong> Tools</strong> tab (see Testing: tools and runs).
      </P>
      <InfoBox type="info">
        The list is read from the code at the commit the server has checked out: it says what
        tests exist. Whether each one passes comes from CI&apos;s runs on <strong>main</strong>,
        read from GitHub (see Last results below). How each tool did is on the Tools and Runs
        tabs.
      </InfoBox>

      <H3>The header</H3>
      <P>
        The header names the branch and commit the list was made from (&ldquo;At main 1a2b3c4,
        checked out on the server&rdquo;), how long ago it was made and the day the code was
        committed. Then the totals: the automated tests and their files, split into unit tests
        and API tests, then the other groups. When the server has checked out a newer commit, the
        heading says &ldquo;Listed at main 1a2b3c4, the code before the last deploy&rdquo; and a
        line names the newer commit, whose list is being made; it shows within a minute. If the
        list could not be made, the header says why, keeps the last one that could (or says there
        is no list yet), and says when it is tried again: ten minutes after the failed try. A file
        or registry line the list cannot place is named under <strong>not listed</strong>: the
        pull request check fails on the same thing.
      </P>

      <H3>Last results</H3>
      <P>
        Below the totals, <strong>Last results on main</strong> names the last CI run on
        <strong> main</strong> that was read, with its status, how long ago, its commit and its
        counts (&ldquo;1,612 passed, 1 failed, 3 skipped&rdquo;); tap it to open the run. Only
        runs on main set a test&apos;s result: a pull request&apos;s failures show on its own run
        page and change nothing here. Until a run on main has been read (a GitHub key saved on
        the Settings tab), the line says there are no results from main yet.
      </P>
      <P>
        Every result is a word in its colour, never the colour alone:
      </P>
      <DataTable
        head={['Result', 'What it means']}
        rows={[
          ['Passed', 'It passed in the last run on main that ran it'],
          ['Failed', 'It failed there; its error shows under it'],
          ['Skipped', 'The test was told to skip; the reason shows when it gave one'],
          ['To do', 'Marked to do: not counted as a failure'],
          ['Did not run', 'The file failed outside its tests before any of them reported (on loading), so its tests did not run. A file that fails in its teardown (an after hook of the whole file) once its tests reported shows Failed with that error, and its tests keep their own results'],
          ['Results incomplete', 'The run reported fewer tests than the file holds: it stopped before the end of the file'],
          ['No result', 'No run on main in the last 30 days ran it, the run stopped before it reported, or the step\u2019s result line left some of the file\u2019s failures or skips out (it keeps 100 failures and 50 skips)'],
        ]}
      />
      <P>
        Two tests of the same name in a file each keep their own result: a result is matched by
        the line the test is written on first, then by its name. The tests inside a skipped
        describe block show Skipped. Results are kept for 30 days; the runs themselves stay 13
        months on the Runs tab.
      </P>

      <H3>Why a count can be behind</H3>
      <P>
        &ldquo;Checked out on the server&rdquo; means the code the last deploy put on the server,
        which is normally the code it runs. The page never shows <strong>main</strong> as it is on
        GitHub, or an open pull request: a merge shows here only once its deploy has finished,
        and then within a minute. A pull request&apos;s own count is in its checks, in the job
        summary of the Areas job. A merge that changes only the two phone apps
        (<Mono>office-app/</Mono> or <Mono>android-app/</Mono>) does not deploy, so its tests show
        here at the next deploy.
      </P>

      <H3>Groups and suites</H3>
      <DataTable
        head={['Group', 'What it holds', 'How it counts']}
        rows={[
          ['Unit tests', 'Node tests that need no database: shared rules, till rules, the venue hub, the simulator, the two phone apps, and the Tests list itself', 'Tests'],
          ['API tests', 'The API\u2019s own tests, on a database of their own', 'Tests'],
          ['Other pipeline checks', 'Checks in the GitHub workflows that are not node tests: the Windows installers, the nightly simulator, the weekly fake clock, the builds, the deploy', 'Checks'],
          ['Run by hand', 'Tools developers and agents run: browser checks, simulator scenarios, the fake clock, Pepper\u2019s evaluation and others', 'Tools'],
          ['Office test tools', 'Test tools in the office for people at a group: Test data, the widget test, the kitchen test bench and others, each with its actions', 'Tools'],
          ['Manual checks', 'Checks a person does by hand and records with evidence: the printer trial, the phone apps on a real phone, the simulator\u2019s acceptance, a browser check of a change and others (Help: Testing: manual checks)', 'Checks'],
        ]}
      />
      <P>
        Each suite shows where it runs (every pull request, some pull requests, nightly, weekly, on
        deploy, by hand or in the office), what it needs (Postgres and Redis, Windows, real
        hardware, a paid model) and whether it wipes a database. <strong>Wipes a database</strong>{' '}
        means it empties a database or deletes rows from one: the API tests, the browser checks,
        the simulator, the fake-clock runs, Pepper&apos;s evaluation and the others that start
        from a database of their own, and the office&apos;s Test data page, whose Delete removes
        the rows its generator marked. A tool that only writes, such as the smart report check or
        the widget test (a booking made there is a real booking), does not carry it; its page says
        where it writes. Tap a suite to open it.
      </P>

      <H3>A suite</H3>
      <P>
        A suite shows what it is, where and when it runs, the command that runs it, what it
        needs, who can use it (for the office&apos;s test tools: the module and level, or platform
        admins) and the database it wipes or writes to, with its files below grouped by area.
        Each file shows its number of tests, its CI part for API tests (four parts, and the
        cross-tenant sweep on its own), whether it wipes its database (an API test file that
        calls <Mono>resetAndSeed</Mono>, which empties it) and its tags. When runs on main report
        the suite&apos;s results, each file starts with its last result there, for example
        &ldquo;Failed, 1 of 12 tests failed&rdquo; (with how many were reported when the run
        stopped short), or &ldquo;Results incomplete, 20 of 24 reported&rdquo;. A test the run
        did not report shows No result, never Passed. Tap a file to see its tests.
      </P>
      <P>
        A file taken out in the last 30 days is listed under <strong>Files gone in the last 30
        days</strong>, crossed through, and still opens with the tests it had. A suite taken out
        of the registry still opens for 30 days in the same way.
      </P>

      <H3>A file</H3>
      <P>
        A file lists its tests in the order they are written, each with its line. A test made in a
        loop is one line, for example &ldquo;7 tests made in a loop&rdquo;, with the name it is
        made from: the names themselves come from a run. The file&apos;s <strong>Last on
        main</strong> says how it did in the last run on main, with a link to that run. Each test
        shows its last result: a failed one with what failed (the test itself, a before or after
        hook, its describe block, or the file outside its tests), the test it was in and its
        error; a skipped one with its reason; and a test that passes now but failed in the last 30
        days with <strong>Last failed on main</strong> and the day, linked to that run. Tests made
        in a loop that failed or were skipped are listed by their own names under
        <strong> Tests made in a loop, from the last run on main</strong>. A test can carry a
        tag:
      </P>
      <DataTable
        head={['Tag', 'What it means']}
        rows={[
          ['near midnight', 'The file sells two trading days (sellTwoDays), so its tests can behave differently near midnight'],
          ['closed days', 'The file picks a day past the closed days (openDay) or reopens them (reopenClosedDays), so it depends on the fixture venue\u2019s closed days, 25 and 26 December'],
          ['may skip', 'The test skips itself when something it needs is missing, as the installer test does in CI'],
          ['skipped', 'The test is written as test.skip or test.todo, so it never runs'],
          ['only', 'The test is marked test.only, to run on its own'],
        ]}
      />
      <P>
        Tests taken out of a file in the last 30 days follow, each with the commit it was gone
        since. After 30 days they drop off the list.
      </P>

      <H3>Each test over time</H3>
      <P>
        Each test&apos;s row has a strip of its last 30 results on main, oldest on the left, with
        the results written beside it (&ldquo;28 passed, 2 failed&rdquo;). Results are kept 30
        days, so the strip only goes back that far, and the page says so. Each result has its own
        shape as well as its colour:
      </P>
      <DataTable
        head={['Result', 'Shape', 'What it means']}
        rows={[
          ['Passed', 'A blue bar', 'It passed in that run'],
          ['Failed', 'A tall red bar', 'It failed in that run'],
          ['Skipped or to do', 'A low grey bar', 'It was told to skip, or is marked to do'],
          ['Did not run', 'A hollow red box', 'The file failed before its tests reported, so it did not run'],
          ['Not known', 'A dashed grey box', 'The run did not say: it stopped before the file reported, or its result line named only the first 100 failures. Never counted as passed'],
          ['Not in the file yet', 'A grey dash', 'The run was before the test was written'],
        ]}
      />
      <P>
        Tap <strong>History</strong> on a row to open the test&apos;s own view in its row (the
        link can be shared). It has the strip at full size: tap a result, or move along the strip
        with the arrow keys, to see that run&apos;s result with <strong>Open run</strong>; the
        newest is picked first, and <strong>Each of the 30 runs as a list</strong> has them all as
        links. Below are how many of the runs in the 30 days it passed and failed,
        <strong> Last passed</strong> and <strong>Last failed</strong> with their runs, and the
        last failure&apos;s error (its first 2 KB; the run&apos;s log has the rest).
      </P>
      <P>
        For an API test, the view also says how it did at each of the fake clock&apos;s moments in
        the latest fake-clock run on main (the weekly one, or one started by hand with Run
        workflow): <strong>Passed</strong>, <strong>Failed</strong> with its error,{' '}
        <strong>Skipped</strong>, <strong>Did not run</strong> when its file failed on loading
        there, <strong>Not known</strong> when that moment did not name all its failures and
        skips, or <strong>Not in the file yet</strong>. A row whose test failed at a moment says,
        for example, <strong>Failed at 03:30 on the fake clock</strong>. The Trends tab lists the flaky tests and the tests that fail at a risky
        hour, each linked to this view (Help: Testing: trends and the weekly mail).
      </P>

      <H3>Search and filters</H3>
      <P>
        Type at least two letters of a test&apos;s name or file and press <strong>Search</strong>.
        Listed tests come first, names that start with the words before the rest; then tests gone
        in the last 30 days, marked <strong>Gone since</strong> and crossed through. At most 50
        show. A test made in a loop says <strong>Made in a loop</strong> above its name. Tap a
        result to open its file with the test marked <strong>Found</strong>, so a failing
        test&apos;s name from an email or a pull request leads straight to it;
        <strong> Back to results</strong> above the file returns to the search.
      </P>
      <P>
        Pick an <strong>Area</strong>, or tap a <strong>Runs</strong> (where it runs),
        <strong> Needs</strong> or <strong>Wipes a database</strong> chip. To take a filter off,
        pick <strong>Any area</strong>, tap the chip again, or use <strong>Clear filters</strong>.
        A suite keeps the area and wipes filters for its files. A link with a filter the page does
        not know says the filters could not be applied, with Clear filters.
      </P>
      <P>
        If the list cannot be loaded, the page says so with <strong>Try again</strong>; search
        still works.
      </P>

      <H3>Links</H3>
      <P>
        Every level has its own address, so a link can be shared: <Mono>/testing/tests</Mono> for
        the list (with its filters), <Mono>/testing/tests/api</Mono> for a suite,
        <Mono> /testing/tests/api/api/test/core-moves.test.mjs</Mono> for a file, and the same
        with <Mono>?test=</Mono> and a test&apos;s name for that test&apos;s own view.
      </P>

      <P>
        A failing test on a run&apos;s page links to its file here with the test marked
        <strong> From the run</strong>, and <strong>Back to the run</strong> above the file returns
        to it.
      </P>

      <H3>Not on the page yet</H3>
      <P>
        Running anything from the page, a filter by last result and adding a failing test to the
        backlog come in later steps. The views by area and by pipeline are not built yet. Checks
        done by hand are recorded on the Manual checks tab (Help: Testing: manual checks).
      </P>
    </section>
  )
}
