// src/pages/docs/testing.jsx
// The Docs page's "Tests list" section (the testing area, docs/TESTING.md
// Part 2, step C1). Docs.jsx gathers every file in this folder (except
// parts.jsx) and shows them by order, then id.
import { H2, H3, P, Mono, Code, DataTable, InfoBox } from './parts.jsx'

export const id = 'testing'
export const label = 'Tests list'
export const order = 472

const CLI = `# the list as one JSON document; the counts for a pull request's text
node scripts/testing/catalogue.mjs json
node scripts/testing/catalogue.mjs summary
# exit 1 when a test file is in no suite, a registry path is gone, a
# workflow job or step the registry names is not found (a step's name: or
# run: exactly), the simulator's checks can't be read, or a row comes twice
node scripts/testing/catalogue.mjs check
# one line for a pull request: the counts and what the branch adds
node scripts/testing/catalogue.mjs pr origin/main
#   --rev <commit>     read a commit through git cat-file (no checkout)
#   --root <dir>       another checkout (the lister's tests use fixture trees)
#   --registry <file>  this registry, not the commit's own
node --test scripts/testing/test/*.test.mjs     # the lister's own tests`

const SUITE = `{
  "id": "api", "name": "API tests", "group": "api", "kind": "node",
  "globs": ["api/test/*.test.mjs"],
  "parts": { "total": 4, "alone": ["api/test/tenant-sweep.test.mjs"], "slow": { "api/test/reports-build.test.mjs": 144 } },
  "command": "cd api && eval \\"$(../scripts/test-env.sh <name>)\\" && npm test",
  "needs": ["postgres-redis"],
  "wipes": { "database": "A database of its own ..." },
  "runs": { "where": "every-pr", "workflow": ".github/workflows/ci.yml", "job": "api-tests", "step": "Tests" },
  "docs": ".claude/skills/macaroonie-test-db/SKILL.md"
}`

export function Section() {
  return (
    <section id="testing" data-doc="">
      <H2>Tests list</H2>
      <P>
        The Testing page&apos;s Tests tab lists every test and check at the commit the server has
        checked out, for platform admins. It is read from the code and never runs anything: Node
        22 has no list-only mode, and loading an API test file runs its <Mono>before()</Mono>,
        which empties its database. Four parts: a registry, a lister, a CI check, and the
        platform&apos;s job, table, routes and page. Design: <Mono>docs/TESTING.md</Mono> Part 2
        (appendix C).
      </P>

      <H3>The registry: scripts/testing/suites.json</H3>
      <P>
        Every suite, tool and check, in six groups (<Mono>unit</Mono>, <Mono>api</Mono>,
        <Mono> pipeline</Mono>, <Mono>hand</Mono>, <Mono>office</Mono>, <Mono>manual</Mono>). A
        new test inside an existing glob needs no edit; a new kind of suite, tool or manual check
        does.
        <Mono> automated</Mono> names the groups the headline count adds up (node tests only, T8);
        <Mono> tags</Mono> maps a helper call to a tag (<Mono>sellTwoDays</Mono> gives
        &ldquo;near midnight&rdquo;; <Mono>reopenClosedDays</Mono> and <Mono>openDay</Mono>, which
        steps past the fixture venue&apos;s closed days, give &ldquo;closed days&rdquo;).
      </P>
      <Code>{SUITE}</Code>
      <DataTable
        head={['kind', 'What a row is', 'Read from']}
        rows={[
          ['node', 'A top-level test() call: its name and line; a call inside a for, for await, .map() or .forEach() loop is one row, kind loop, with how many it makes when the array can be read (a literal array, or a const declared in the file; nested loops multiply)', 'globs'],
          ['count', 'A line matching pattern (a row per match when the pattern has a group; nameFrom: last-string takes the line\u2019s last string)', 'file, pattern'],
          ['steps', 'A named step of a workflow job, found by its match text', 'runs.workflow, runs.job, checks'],
          ['simulator', 'A scenario, with the named checks it reports (made: the CHECKS arrays, with RUN_CHECKS for a chain and LOAD_CHECKS for a load run); perScenario lists each file under sim/scenarios, once even when the run names it twice', 'globs, checkFiles'],
          ['tool', 'One tool run by hand', 'file'],
          ['office', 'An action of a test tool in the office, found by its match text in the page', 'file, items'],
          ['manual', 'A check a person does by hand (C3, the section Manual checks): one row, on its file (at its match when it has one); the list keeps its status, proves, steps, areas, paths, notCounted, evidence and tool for the Manual checks tab', 'file, match'],
        ]}
      />
      <P>
        <Mono>needs</Mono>: postgres-redis, windows, android-sdk, hardware, paid-model.
        <Mono> runs.where</Mono>: every-pr, some-prs, nightly, weekly, deploy, by-hand, office.
        <Mono> wipes.database</Mono> names the database a suite empties or deletes rows from
        (only the office&apos;s Test data page touches live, and its Clear removes only the rows
        its generator marked). A suite that only writes has <Mono>wipes: null</Mono> and
        <Mono> writes</Mono>, the database it writes to (the smart report and forecast notes
        checks, the widget test). <Mono>who</Mono> says who can use an office tool or the key
        checks: a module and level, or platform admins. <Mono>checkFiles</Mono> names the files a
        simulator suite reads its check arrays from.
      </P>
      <P>
        Wipes is decided per row by the lister: a <Mono>node</Mono> file wipes when the suite has
        <Mono> wipes</Mono> and the file calls <Mono>resetAndSeed</Mono>; every file of any other
        kind of suite wipes when the suite has <Mono>wipes</Mono>. So the Wipes a database filter
        keeps the browser checks, the simulator, the fake-clock runs and the office&apos;s Test
        data page.
      </P>

      <H3>The lister: scripts/testing/catalogue.mjs</H3>
      <P>
        Plain Node with no dependencies, like <Mono>scripts/check-areas.mjs</Mono>. It tokenises
        each file (strings, template literals, comments and regex literals skipped), finds each
        top-level test and its line, its area through <Mono>check-areas.mjs which</Mono> (the
        commit&apos;s own copy and <Mono>areas.json</Mono> when listing another commit), its CI
        part (below), whether the file calls <Mono>resetAndSeed</Mono> (wipes) and its tags
        (<Mono>skipped</Mono>, <Mono>only</Mono>, <Mono>may skip</Mono>, and the registry&apos;s
        helper tags). A regex literal is told from a division by the token before it: after a
        {' '}<Mono>)</Mono> only when it closes an if, while, for or with head, after a
        {' '}<Mono>{'}'}</Mono> only when it closes a block; the expressions inside a template
        literal&apos;s <Mono>{'${...}'}</Mono> skip their comments and regex literals the same way.
        Repeated names in one file get &ldquo;(2)&rdquo;, &ldquo;(3)&rdquo;, never a name the file
        has of its own. A listing of the whole repository takes under a second.
      </P>
      <P>
        Which part of CI an API test file runs in is <Mono>partsOf()</Mono> in
        <Mono> scripts/testing/parts.mjs</Mono> (25 Dec 2026), the one rule for{' '}
        <Mono>ci.yml</Mono>, <Mono>fake-clock-run.sh --shard</Mono> and this list. A run is as long
        as its longest part, so the files are dealt out by time: those in the registry&apos;s{' '}
        <Mono>parts.slow</Mono> (seconds, from 20 up) first, the longest to the emptiest part, then
        the others, counted as 8 seconds each, in name order. A new file needs nothing.{' '}
        <Mono>node scripts/testing/parts.mjs 2/4</Mono> prints a part&apos;s files;{' '}
        <Mono>parts.mjs times &lt;job logs&gt;</Mono> prints a new <Mono>slow</Mono> list from the
        result lines in CI&apos;s logs. <Mono>parts.mjs notes</Mono> prints the registry&apos;s{' '}
        <Mono>parts.notes</Mono>, the API tests that read the repo&apos;s notes: all a pull request
        that changes only notes runs of them. A new test that reads the notes is added there
        (<Mono>scripts/testing/test/what-changed.test.mjs</Mono> fails until it is).
      </P>
      <P>
        How many tests a row stands for is <Mono>countOf()</Mono>, exported by the lister: a loop
        its entries (1 when they can&apos;t be read), a simulator scenario its named checks,
        anything else one. Every row carries it as <Mono>counts</Mono>; the suite totals, the
        header and every count on the page are sums of it, never worked out again.
        <Mono> stepIn()</Mono> finds a step in a workflow job by its <Mono>name:</Mono> or
        <Mono> run:</Mono> value, exactly.
      </P>
      <Code>{CLI}</Code>
      <P>
        <Mono>check</Mono> runs in CI&apos;s <Mono>areas</Mono> job (&ldquo;Every test file in a
        suite&rdquo;), beside the lister&apos;s own tests; on a pull request,
        &ldquo;The count of tests in the summary&rdquo; adds the <Mono>pr</Mono> line to the job
        summary.
      </P>

      <H3>Tables (migration 373)</H3>
      <DataTable
        head={['Table', 'What it holds']}
        rows={[
          ['test_cases', 'One row per test or check: suite, file, name (unique together), kind, line, made, counts (how many tests it stands for, the lister\u2019s countOf), area, part, wipes, tags, first_seen and first_commit, seen_commit, gone_at and gone_commit. A test missing from a new list is marked gone and removed 30 days later; one that comes back is listed again.'],
          ['test_list', 'One row (id 1): the listed commit, branch and commit date, listed_at, the groups, suites, totals and not-listed lines as jsonb, the last failed try (tried_sha, tried_at, error) and the lease (lease_until, lease_by).'],
        ]}
      />
      <P>
        Both are platform tables: no <Mono>tenant_id</Mono>, no RLS, read and written in system
        mode only behind <Mono>requirePlatformAdmin</Mono>, like <Mono>backlog_items</Mono>.
        Reports leave them out (the platform&apos;s own decision in
        <Mono> api/src/reports/catalogue/group.js</Mono>).
      </P>

      <H3>The job: test-runs</H3>
      <P>
        <Mono>api/src/jobs/test-runs.js</Mono> (label &ldquo;Test runs and the Tests
        list&rdquo;, every minute) calls <Mono>refreshTestList()</Mono> in
        <Mono> api/src/services/testingList.js</Mono>, then <Mono>pollRuns()</Mono> for the
        runs from GitHub (the section Test runs from GitHub). Either one failing leaves the other
        running. <Mono>refreshTestList()</Mono>{' '}
        reads the checkout&apos;s commit from <Mono>.git</Mono> each cycle, as
        <Mono> platformStatus.js</Mono> does (a worktree&apos;s <Mono>gitdir</Mono> file and
        packed refs included), and does nothing when <Mono>test_list</Mono> already has it. For a
        new commit it takes a five-minute lease on the <Mono>test_list</Mono> row (rule 16: one
        PM2 process lists, the others skip), runs the lister once as a child process
        (<Mono>json --rev &lt;commit&gt;</Mono>, two minutes at most) and writes the rows in one
        system-mode transaction, in chunks of 1,000 (a row the lister named twice is written once,
        the first standing, so one slip never fails the whole list). A failure is recorded on the
        row and tried again after ten minutes (<Mono>RETRY_MS</Mono>); the page keeps the last list
        that could be made.
      </P>
      <InfoBox type="info">
        The list says what is in the code at the checked-out commit. After a deploy that fails
        between its reset and its restart, the checkout can be ahead of the running API; the page
        says &ldquo;checked out&rdquo;, never &ldquo;running&rdquo;.
      </InfoBox>

      <H3>Routes: /api/platform/testing</H3>
      <DataTable
        head={['Route', 'Returns']}
        rows={[
          ['GET tests', 'The list\u2019s commit and the commit checked out now, the totals, the not-listed lines and the last error (its commit, when, the text and retry_at, ten minutes on); each group\u2019s suites with files and tests summed from test_cases.counts under the filters; the areas with their counts. Filters: area (none for no area), runs, needs (nothing for none), wipes=1.'],
          ['GET tests/search?q=', 'Tests and checks whose name or file has the words (two characters at least): listed ones first, then those gone in the last 30 days (gone_at, gone_commit); names that start with the words first; 50 at most, with how many matched.'],
          ['GET tests/:suite', 'A suite with writes and who, and its files with area, part, wipes, rows, tests, loops and the tags every row has; gone_files, the files whose rows are all gone in the last 30 days. A suite taken out of the registry still answers for 30 days from its gone rows (removed: true); 404 when it has none. Takes area and wipes.'],
          ['GET tests/:suite/file?path=', 'A file\u2019s rows in line order with counts, and those gone in the last 30 days with their commit (404 when the file has none).'],
        ]}
      />
      <P>
        Every route is behind <Mono>requireAuth</Mono> and <Mono>requirePlatformAdmin</Mono>{' '}
        (<Mono>api/src/routes/testing.js</Mono>, mounted by <Mono>api/src/areas/testing.js</Mono>).
        Tests: <Mono>api/test/testing-tests.test.mjs</Mono> (routes, refusals, filters, search,
        gone files and removed suites, the retry time) and
        <Mono> api/test/testing-refresh.test.mjs</Mono> (the refresh, gone rows, the lease,
        failures, worktrees, a row named twice).
      </P>

      <H3>The page</H3>
      <P>
        <Mono>admin/src/pages/Testing.jsx</Mono>, loaded lazily from
        <Mono> admin/src/routes/testing.jsx</Mono>, began as four tabs (Trends, Manual checks
        and Estimates came later, in their own sections): Tools (<Mono>/testing</Mono>{' '}
        and <Mono>/testing/tools</Mono>), Runs, Tests and Settings (the first, second and last
        in the section Test runs from GitHub). The Tests tab (<Mono>TestsTab.jsx</Mono>) is at
        <Mono> /testing/tests</Mono>, <Mono>/testing/tests/:suite</Mono> and
        <Mono> /testing/tests/:suite/*</Mono> (the file&apos;s path). Its parts are in
        <Mono> admin/src/components/testing/</Mono>: the header, the filters (kept in the query
        string), the suite list, a suite, a file and the search results; <Mono>words.js</Mono>{' '}
        holds the words for the registry&apos;s codes. A list that cannot be loaded shows Try
        again with search still working; filters the API refuses show Clear filters; while the
        list&apos;s commit is not the one checked out the page asks again every 30 seconds
        (every five minutes while the newer commit&apos;s try has failed), and a new list refetches the suite and
        file it shows. Linked from <Mono>PLATFORM_NAV</Mono> in
        <Mono> AppShell.jsx</Mono> and <Mono>PLATFORM_SECTION</Mono> in <Mono>AskBar.jsx</Mono>,
        with a search-only record in <Mono>shared/nav/testing.js</Mono>.
      </P>
    </section>
  )
}
