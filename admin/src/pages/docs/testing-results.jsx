// src/pages/docs/testing-results.jsx
// The Docs page's "Results per test" section (the testing area,
// docs/TESTING.md Part 2, step C2): the reporter and the result line on each
// CI test step, the Windows installers' check lines, test_file_results and
// test_failures, how the job writes them and how the Tests tab and a run's
// page read them; C4's history per test (the strip, last pass and failure,
// the fake clock's moments). Docs.jsx gathers every file in this folder
// (except parts.jsx) and shows them by order, then id.
import { H2, H3, P, Mono, Code, DataTable, InfoBox } from './parts.jsx'

export const id = 'testing-results'
export const label = 'Results per test'
export const order = 474

const STEP = `code=0
node --test --test-reporter=tap --test-reporter-destination=stdout \\
  --test-reporter=./scripts/testing/jsonl-reporter.mjs \\
  --test-reporter-destination="$RUNNER_TEMP/tests-shared.jsonl" \\
  shared/test/*.test.mjs shared/pos/test/*.test.mjs || code=$?
node scripts/testing/tests-result.mjs --step shared "$RUNNER_TEMP/tests-shared.jsonl"
exit $code`

const LINE = `TESTPLAT-RESULT {"kind":"tests","v":1,"step":"api-1","sha":"1a2b3c4...",
  "counts":{"tests":412,"passed":409,"failed":1,"skipped":2,"todo":0,"files":61,"files_failed":0},
  "ms":301234,
  "files":[{"f":"api/test/bookings.test.mjs","s":"api","p":40,"x":1,"k":0,"t":0,"l":41,"ms":5120}, ...],
  "failures":[{"f":"api/test/bookings.test.mjs","n":"a walk-in takes the table",
    "path":"walk-ins > a walk-in takes the table","k":"test","at":212,"d":208,"e":"AssertionError: ..."}],
  "skips":[{"f":"...","n":"...","k":"skipped","r":"no printer here","d":40}],
  "failures_total":1,"skips_total":2}`

const CHECK = `TESTPLAT-CHECK {"step":"Install","text":"the service is running","ok":true,"line":118}
...
TESTPLAT-RESULT {"kind":"checks","v":1,"script":"hub/test/windows/install-test.ps1",
  "shell":"pwsh","checks":[{"step":"Install","text":"the service is running","ok":true,"line":118}, ...]}`

export function Section() {
  return (
    <section id="testing-results" data-doc="">
      <H2>Results per test</H2>
      <P>
        Step C2 of the test platform: each CI test step reports every test&apos;s result with its
        file, the test-runs job keeps them per run, and the Testing page shows a run&apos;s failing
        tests and each test&apos;s last result on <Mono>main</Mono>. Design:
        <Mono> docs/TESTING.md</Mono> Part 2, appendix C4, C5 and C7, and the decisions T3 (failures
        and skips as rows, passes folded into each file&apos;s count) and T4 (only runs on main set
        a test&apos;s status).
      </P>

      <H3>The reporter: scripts/testing/jsonl-reporter.mjs</H3>
      <P>
        A Node test reporter of our own (an async generator, no dependencies) stacked
        <strong> beside</strong> the reporter each step already uses, so the log reads as before.
        Node&apos;s built-in reporters don&apos;t name a passing test&apos;s file; this one writes a
        JSON line per <Mono>test:pass</Mono> and <Mono>test:fail</Mono> as it ends: the file from
        the repository&apos;s root, name, line, nesting, test or suite, duration, skip or todo
        with its reason, and for a failure Node&apos;s failureType, the first 2 KB of the error and
        the line it was thrown from. An event of the file itself is flagged{' '}
        <Mono>fileLevel</Mono>: Node names it with the file&apos;s path, its whole path for a
        top-level <Mono>after()</Mono> that failed. A failure on import also carries the last 2 KB
        the file wrote to stderr, where the real error is. The reporter flags must come before the file list: after it Node ignores them
        silently.
      </P>

      <H3>The result line: scripts/testing/tests-result.mjs</H3>
      <P>
        <Mono>--step &lt;label&gt; &lt;jsonl&gt;</Mono> reads the reporter&apos;s lines back and
        prints one <Mono>TESTPLAT-RESULT</Mono> line at the end of the step. A test is what the
        lister lists (each <Mono>test()</Mono> or <Mono>it()</Mono>, at the top or inside
        <Mono> describe()</Mono>): a describe is not a test, subtests fold into their test, a todo
        is never a failure. A describe&apos;s or the file&apos;s hook that failed makes its tests
        kind <Mono>hook</Mono> with the hook&apos;s error; a file that failed outside its tests is
        one failure of kind <Mono>file</Mono> (its tests that passed stay counted: a teardown that
        failed after them fails the file, not them). A skipped or todo describe is reported by
        Node alone: its tests are the lister&apos;s inside it (<Mono>testsUnder()</Mono>), each a
        skip row. A failure or skip carries <Mono>d</Mono>, the line its test is written on, so
        two tests of the same name are told apart; a row that stands for a loop&apos;s tests carries
        <Mono> m</Mono>, how many. Each file&apos;s counts sit beside
        <Mono> l</Mono>, how many tests the lister reads in it at this commit
        (<Mono>readTests()</Mono> and <Mono>countOf()</Mono> from
        <Mono> scripts/testing/catalogue.mjs</Mono>), and its registry suite. Up to 100 failures
        and 50 skips; the line is kept under 64 KB (errors shortened first, then entries dropped
        from the end, counted in the totals). A file whose failure or skip rows were left out is
        marked <Mono>c</Mono>: its rows are incomplete. It always exits 0: the step keeps the tests&apos; own
        exit code.
      </P>
      <Code>{LINE}</Code>

      <H3>CI&apos;s test steps</H3>
      <P>
        In <Mono>.github/workflows/ci.yml</Mono>: the API tests (each of the four parts and the
        sweep, step <Mono>api-1</Mono> to <Mono>api-4</Mono> and <Mono>api-sweep</Mono>, spec
        beside the reporter), the shared, hub and simulator unit tests (TAP, as before) and the
        Tests list&apos;s own tests in the areas job (<Mono>lister</Mono>). Each step is written
        the same way:
      </P>
      <Code>{STEP}</Code>
      <P>
        Nothing else changed: no permissions, secrets or artifacts; the API step&apos;s part comes
        in through <Mono>env: PART</Mono> from the matrix. <Mono>tools.js</Mono>&apos;s
        <Mono> ci</Mono> tool reads the jobs <Mono>api-tests</Mono>, <Mono>shared-tests</Mono> and
        <Mono> areas</Mono> (<Mono>resultJobs</Mono>), every step&apos;s line in each job&apos;s log
        (the last line of a step that ran twice).
      </P>

      <H3>The Windows installers: TESTPLAT-CHECK lines</H3>
      <P>
        <Mono>hub/test/windows/install-test.ps1</Mono> and
        <Mono> remote/test/windows/install-test.ps1</Mono>: their <Mono>Check</Mono> function also
        prints a <Mono>TESTPLAT-CHECK</Mono> line (the step, the check&apos;s text, ok and its line
        in the script), and the script ends with one <Mono>TESTPLAT-RESULT</Mono> of kind
        <Mono> checks</Mono> with every check and the PowerShell it ran in (<Mono>powershell</Mono>
        for Windows PowerShell 5.1, <Mono>pwsh</Mono> for 7). A script that stopped before its end
        has no result line: the reader takes its check lines so far and marks it stopped.
      </P>
      <Code>{CHECK}</Code>

      <H3>Reading and writing: testing/resultLine.js and services/testingResults.js</H3>
      <P>
        <Mono>resultLine.js</Mono>&apos;s kinds <Mono>tests</Mono> and <Mono>checks</Mono>{' '}
        shape-check each line (strings cut, lists capped, paths checked) and combine a run&apos;s
        jobs: the counts of every step, the failures and skips each with its step and suite, files
        short of the list, and the jobs with no line (<Mono>missing</Mono>, with why). Only the
        first 80 characters of a log line are matched by a pattern; the rest is cut off by position
        and trimmed, so a long line never costs a pattern&apos;s backtracking. The reader marks a
        file <Mono>c</Mono> too when its rows number fewer than its counts. The run&apos;s
        one-line result is its counts (<Mono>countsLine()</Mono>), the files incomplete and the
        jobs with no results. When the job follows a finished run (<Mono>follow()</Mono> in
        <Mono> services/testingRuns.js</Mono>) it writes the rows with
        <Mono> writeResults()</Mono> in the same transaction as the run, under the run&apos;s
        <Mono> gh_attempt</Mono>; a re-run&apos;s new attempt writes its own rows beside the
        earlier attempt&apos;s (since migration 375, so flaky tests can compare them), every reader
        but the flaky rule takes the run&apos;s current attempt (<Mono>x.attempt =
        r.gh_attempt</Mono>), and the cleanup deletes rows older than 30 days
        (<Mono>pruneResults()</Mono>, <Mono>KEEP_DAYS</Mono>). A fork&apos;s run is never read.
      </P>

      <H3>Tables (migrations 374 and 375)</H3>
      <DataTable
        head={['Table', 'What it holds']}
        rows={[
          ['test_file_results', 'One row per run, attempt, step and file (the unique index test_file_results_attempt_key on (run_id, attempt, step, file), migration 375): attempt (the run\u2019s gh_attempt the rows came from), tool, kind (tests or checks), step (api-2, shared; for checks the PowerShell), suite, file, passed, failed, skipped, todo, listed (the lister\u2019s count at the run\u2019s commit), file_failed (failed outside its tests, or a script that stopped), last_line (a stopped script: the line of the last check it printed), rows_complete (false when the line left some of its failures or skips out), duration_ms, on_main and created_at (the run\u2019s). Kept 30 days.'],
          ['test_failures', 'Each run\u2019s failing tests and checks, and its skipped and todo tests, per attempt (attempt, migration 375): step, file, name (as the lister lists it; the file\u2019s path for kind file; a check\u2019s text), path (describe > name), status (failed, skipped, todo), kind (test, hook, suite, file, check), line (where it failed), decl_line (where the test is written), error (2 KB at most, a skip\u2019s reason, or a check\u2019s step), on_main, created_at. Kept 30 days.'],
        ]}
      />
      <P>
        Platform tables like <Mono>test_runs</Mono>: no <Mono>tenant_id</Mono>, system mode only,
        behind <Mono>requirePlatformAdmin</Mono>; deleted with their run (cascade). Reports leave
        them out (the platform&apos;s line in <Mono>api/src/reports/catalogue/group.js</Mono>), and
        <Mono> resetAndSeed()</Mono> truncates them.
      </P>

      <H3>A test&apos;s last result</H3>
      <P>
        Only runs on main that are not pull requests count (<Mono>on_main</Mono>). A file&apos;s
        last result is its rows in the newest such run that reported it (its current attempt), summed over the
        run&apos;s steps (a script runs once per PowerShell), as <Mono>fileStatus()</Mono> words it:
      </P>
      <DataTable
        head={['File', 'A test with no row of its own']}
        rows={[
          ['failed: a test failed, or the file failed outside its tests after some reported', 'passed, or no_result when the file reported fewer than listed or its rows are incomplete'],
          ['not_run: it failed outside its tests before any reported', 'not_run, with the file\u2019s error'],
          ['incomplete: fewer reported than listed', 'no_result (which ones ran is not known)'],
          ['passed (or every test skipped)', 'passed'],
          ['checks: the script stopped', 'passed up to last_line, no_result after it'],
        ]}
      />
      <P>
        A listed test is matched to its row by the line it is written on and its name first
        (<Mono>sameTest()</Mono>: the lister lists the second &ldquo;X&rdquo; of a file as
        &ldquo;X (2)&rdquo;), then by its name; a check by its line, since check texts can
        repeat. A failed or skipped row that matches no listed name is a test made in a loop and
        is returned apart (<Mono>other_results</Mono>). Each test also carries its last failure on
        main within 30 days (<Mono>last_fail</Mono>: the run and when), so a test that passes now
        says when it last failed.
      </P>
      <P>
        One run&apos;s result for each listed test is <Mono>resultsIn(fr, rows, listed)</Mono>:
        <Mono> fr</Mono> the file&apos;s summed row of that run, <Mono>rows</Mono> its failing,
        skipped and todo rows, matched by <Mono>matchRows()</Mono>. The last result, each run of
        the strip, the last pass and the flaky rule all call it, so a test never reads as passed
        in one place and not known in another.
      </P>

      <H3>Each test over time (C4)</H3>
      <P>
        <Mono>lastTestResults(file, listed)</Mono> reads every run on main that reported the file
        in <Mono>KEEP_DAYS</Mono> (<Mono>readFileRuns()</Mono>, each run&apos;s current attempt)
        and works out, for each listed test, its status in each of them with
        <Mono> resultsIn()</Mono>. Nothing is stored: the strip is worked out on each read.
      </P>
      <DataTable
        head={['Field', 'What it is']}
        rows={[
          ['file.history', '{ runs: [{ id, number, at, sha }], kept_days, strip, counted }: the last STRIP (30) runs on main that reported the file, oldest first, and how many there were in KEEP_DAYS'],
          ['test.history', '{ strip, counted, passed, failed }: its status in each of those runs (passed, failed, skipped, todo, not_run, no_result, not_listed), and over every run in KEEP_DAYS how many had a result for it, passed and failed'],
          ['test.last.last_pass, last_fail', 'The newest run of each in KEEP_DAYS (run_id, run_number, at; a failure with its kind and its error, 2 KB at most as kept)'],
          ['not_listed', 'A run made before the lister first saw the test (test_cases.first_seen) at another commit than first_commit: the test was not in the file yet, so the run says nothing about it (never passed)'],
          ['file.clock, test.moments', 'clockMoments(): below; null for a file the fake clock does not run'],
        ]}
      />
      <P>
        The not_listed guard reads when the lister first saw the test, not when it was written:
        runs made before a test&apos;s first list, or a commit the server never listed (two quick
        pushes, only the later deployed), can show the earlier runs as not in the file yet.
      </P>

      <H3>The fake clock&apos;s moments per test</H3>
      <P>
        <Mono>clockMoments(file, listed)</Mono> reads the latest fake-clock run on main, the
        nightly one or one started by hand (<Mono>latestClockRun()</Mono>, on
        <Mono> clockRunsOnMain()</Mono>, the WHERE <Mono>clockTests()</Mono> shares: schedule or
        workflow_dispatch, result kind clock) and, for each moment of its result, each listed
        test&apos;s result there by <Mono>resultsIn()</Mono>, the rule the strip uses: the rows are
        the moment&apos;s failures, skips and to dos for the file (<Mono>clockRows()</Mono>) and the
        file&apos;s run is its entry in the moment&apos;s <Mono>files</Mono>, or a file that ran
        every test it holds when it is not there (<Mono>clockFileRun()</Mono>). So a test is
        <Mono> failed</Mono>, <Mono>skipped</Mono> or <Mono>todo</Mono> by its row,
        <Mono> not_run</Mono> when the file failed outside its tests before any reported (with the
        file&apos;s error), <Mono>no_result</Mono> when the file&apos;s rows are incomplete, and
        <Mono> not_listed</Mono> when the run is from before the test was in its file
        (<Mono>beforeListed()</Mono>, by the run&apos;s <Mono>created_at</Mono> and
        <Mono> sha</Mono>). A pass also needs the moment <Mono>known</Mono>
        (<Mono>momentKnown()</Mono>): every part printed its line with no errors, some tests ran,
        no file reported short (<Mono>short_total</Mono>), its failures were not cut to the 20 a
        moment keeps, and it lists every file that did not simply pass with none cut; otherwise
        it is <Mono>no_result</Mono>, never passed. <Mono>file_errors</Mono> names the moments the
        file failed outside its tests, and <Mono>others</Mono> the failures that match no listed
        name (a loop). It returns
        <Mono> null</Mono> when the sweep does not run the file (<Mono>clockRunsFile()</Mono>:
        every <Mono>api/test/*.test.mjs</Mono> but <Mono>tenant-sweep.test.mjs</Mono>, as
        <Mono> fake-clock-run.sh --shard</Mono> picks them), and <Mono>run: null</Mono> with no
        moments when no run has been read yet.
      </P>

      <H3>Routes: /api/platform/testing</H3>
      <DataTable
        head={['Route', 'Adds']}
        rows={[
          ['GET tests', 'last_main: the newest CI run on main with results (id, run number, status, sha, result_line, created_at) and its counts from its rows'],
          ['GET tests/:suite', 'each file\u2019s last (run, counts, listed, status) and has_results (whether runs on main report the suite at all)'],
          ['GET tests/:suite/file?path=', 'file.last (with the file\u2019s error), file.history and file.clock ({ run: { id, run_number, at, trigger }, moments: [{ id, label, at, status, known }], others: [{ moment, name, error }], file_errors: [{ moment, error }] } or null), each test\u2019s last (status, error, path, kind, last_fail, last_pass), history and moments ([{ id, status, error }], one per moment in order, or null), other_results and has_results'],
          ['GET runs/:id', 'tool_suite and tool_script, so the run page links a failure to its file; result holds steps, failures, skips, short and missing (tests) or shells (checks)'],
        ]}
      />

      <H3>The pages</H3>
      <P>
        <Mono>TestsHeader</Mono>&apos;s Last results on main line; <Mono>SuiteView</Mono>&apos;s
        result chip per file; <Mono>FileView</Mono>&apos;s Last on main fact, a result per test
        (<Mono>ResultBadge</Mono>, a word and an icon as well as the colour), the error
        (<Mono>ErrorText</Mono>, plain text in a <Mono>pre</Mono>), Last failed on main and the
        loop results; with <Mono>?test=</Mono>, <Mono>line=</Mono> and <Mono>run=</Mono> it marks
        the test From the run and links back. <Mono>RunView</Mono>&apos;s Test results (steps,
        failing tests linked by <Mono>failureLink()</Mono>, results incomplete, no results from,
        skipped) and The installer&apos;s checks. Words in <Mono>words.js</Mono>
        (<Mono>RESULT</Mono>, <Mono>FAILED_IN</Mono>, <Mono>CELL</Mono>, and
        <Mono> testLink()</Mono> for a test&apos;s own view) and <Mono>runWords.js</Mono>
        (<Mono>stepWord()</Mono>, <Mono>shellWord()</Mono>).
      </P>
      <P>
        C4: <Mono>TestHistory.jsx</Mono> draws each row&apos;s strip (<Mono>RowHistory</Mono>,
        each result a shape as well as a colour, with the words beside it, 8 px a result so a
        did-not-run box stays hollow), the legend, the moments tags (failed at, did not run at),
        <Mono>ClockFile</Mono> (the file&apos;s facts: the moments it failed at outside its tests
        and a loop&apos;s failures there) and the test&apos;s own view: <Mono>FileView</Mono> opens it in the test&apos;s row
        for <Mono>?test=</Mono> or <Mono>?line=</Mono>, so it has no route of its own. The view
        has the strip at full size in <Mono>Slots</Mono> (<Mono>charts.jsx</Mono>, shared with
        the Trends tab: a tooltip on hover and focus, <Mono>onChoose</Mono> on a tap or the arrow
        keys, <Mono>current</Mono> for where the keys start), the picked run, the counts, the last
        pass and failure, the moments and the runs as a list.
      </P>

      <H3>Tests</H3>
      <P>
        <Mono>scripts/testing/test/tests-result.test.mjs</Mono> runs fixtures through the reporter
        beside spec (pass, fail, skip, todo, a loop, nested describe and subtests, a describe&apos;s
        failing before hook, a file that throws at load, a teardown that fails after passing
        tests, a repeated name, a skipped describe) and checks the exit code, the spec output
        and the result line; also the line&apos;s 64 KB cap, a missing reporter file, and the
        checks reader. <Mono>api/test/testing-results.test.mjs</Mono> has the job write both tables
        from stand-in runs&apos; logs, then reads the Tests tab, a run&apos;s page, the Windows
        checks with a stopped script, a newer passing run, a repeated name, a teardown, rows
        left out, a re-run (both attempts kept), the 30 days and a tenant refused.
        <Mono> api/test/testing-history.test.mjs</Mono> (C4): the strip from seeded rows (every
        status, not_listed, the 30 kept), a re-run&apos;s current attempt, <Mono>resultsIn()</Mono>,
        the flaky rules, and the fake clock&apos;s moments (each status: passed, failed, a file
        that failed on loading, a skip, not known, not in the file yet; known, short, the files
        list cut, a file the sweep does not run; the file&apos;s errors and a loop&apos;s
        failure). For the browser check, <Mono>scripts/testing/github-standin.mjs</Mono>&apos;s
        browser scenario writes result lines from the real files (<Mono>testsLine()</Mono>,
        <Mono> checksLog()</Mono>).
      </P>
      <InfoBox type="info">
        The Windows check lines could not be run here (no PowerShell on Linux): the first runs of
        <Mono> hub-windows.yml</Mono> and <Mono>remote-windows.yml</Mono> after the merge show
        whether they print.
      </InfoBox>
    </section>
  )
}
