// src/pages/help/testing-runs.jsx
// The Help page's "Testing: tools and runs" section: the Testing page's Tools,
// Runs and Settings tabs and a run's page, for platform admins (docs/TESTING.md,
// wave 1). Help.jsx gathers every file in this folder (except parts.jsx) and
// shows them by order, then id.
import { H2, H3, P, Mono, InfoBox, DataTable } from './parts.jsx'

export const id = 'testing-runs'
export const label = 'Testing: tools and runs (platform admins)'
export const order = 536

export function Section() {
  return (
    <section id="testing-runs" data-help="">
      <H2>Testing: tools and runs (platform admins)</H2>
      <P>
        The <strong>Testing</strong> page follows every tool that tests Macaroonie on GitHub: CI on
        every pull request and once a week on main, the deploy&apos;s builds, the deploys themselves, the nightly
        simulator, the venue hub and Remote installers on Windows, and the Android and Office app
        builds. Each of their runs is read from GitHub and kept for 13 months. Only platform admins
        see the page. It opens on the <strong>Tools</strong> tab; <strong>Runs</strong>,
        <strong> Tests</strong> (every test in the code) and <strong>Settings</strong> sit beside
        it.
      </P>
      <InfoBox type="info">
        Nothing on the page starts a run. A tool&apos;s workflow page on GitHub has its own
        <strong> Run workflow</strong> button where it has one. CI has one too, for a full check of
        main at any time; the two phone app builds start on their own, from pushes and pull
        requests.
      </InfoBox>

      <H3>Words on this page</H3>
      <DataTable
        head={['Word', 'What it means']}
        rows={[
          ['Tool', 'A set of automatic checks GitHub runs for Macaroonie, such as CI or the simulator.'],
          ['CI', 'The checks every change must pass before it is merged. They are not run again after the merge: main has a full run of its own every Sunday morning.'],
          ['Run', 'One go of a tool on one version of the code. A run is made of jobs, and each job of steps.'],
          ['Main', 'The version of the code that goes live. Mail is sent about runs on main.'],
          ['Pull request', 'A change waiting to be merged into main. CI runs on each one.'],
          ['Workflow', 'A tool\u2019s set-up file on GitHub, which says when it runs and what it does.'],
        ]}
      />

      <H3>Before anything shows: the GitHub key</H3>
      <P>
        Runs are read with a <strong>read-only</strong> GitHub key that a platform admin saves on
        the <strong>Settings</strong> tab. Until one is saved every tab says &ldquo;Nothing is
        being recorded: no GitHub key is saved&rdquo;. The repository is
        <Mono> mawegrzyn-ux/macaroonie</Mono>. To make the key:
      </P>
      <DataTable
        head={['Step', 'What to do']}
        rows={[
          ['1', 'On github.com, signed in as the account that owns mawegrzyn-ux/macaroonie, tap your picture at the top right, then Settings. This is your account\u2019s Settings, not the Settings tab of the repository.'],
          ['2', 'Developer settings (at the bottom of the list), Personal access tokens, Fine-grained tokens, Generate new token.'],
          ['3', 'Give it a name (for example \u201cMacaroonie Testing page\u201d) and an expiry date. Platform admins are mailed 14 days before it expires.'],
          ['4', 'Resource owner: mawegrzyn-ux.'],
          ['5', 'Repository access: Only select repositories, then pick mawegrzyn-ux/macaroonie.'],
          ['6', 'Repository permissions: Actions, Read-only. GitHub adds Metadata, read-only, by itself. Leave every other permission at No access.'],
          ['7', 'Generate token, and copy it straight away: GitHub shows it only once.'],
          ['8', 'On Testing, Settings, paste it into Add a key and tap Check and save.'],
        ]}
      />
      <P>
        The page reads the repository&apos;s workflows with the key first, and refuses a key
        GitHub turns down, one that cannot read Actions, and one that could change the repository
        (a classic key with the repo or workflow scope). If the Settings tab cannot load whether a
        key is saved, it says so in red with <strong>Try again</strong>, instead of saying there
        is none.
      </P>
      <P>
        Once saved, the key is never shown again: only its last four characters, who saved it and
        when, and the day it expires. It is kept sealed, and never written to a log or a mail.
        Only a platform admin signed in in person can save or remove it: not Pepper&apos;s
        connector, and not someone switched in on a shared device. <strong>Remove saved key</strong> asks
        once more before it goes; the runs already recorded stay, and nothing more is recorded or
        mailed until a key is saved again.
      </P>

      <H3>Tools</H3>
      <P>
        One card per tool. Its heading says how it last finished on <strong>main</strong>{' '}
        (Passed or Failed). Below: what the tool is, its <strong>latest run</strong> on any branch
        (still running, with how many jobs are done and the step it is on), its last 30 days (the runs
        that finished, passed and failed, counted as the Trends tab counts them, and runs from forks
        apart), how it starts and whether its workflow
        has a Run workflow button, and links to <strong>Its runs</strong> and
        <strong> Its workflow on GitHub</strong>. A workflow switched off on GitHub, by hand or by
        GitHub after 60 days without activity, says so in an amber box.
      </P>
      <P>
        <strong>The deploy&apos;s builds</strong> is a job of CI: it builds the office, the kiosk
        designer demo and the till apps exactly as the deploy does, and checks the office&apos;s
        main bundle is under 6 MiB, so a build that breaks fails the pull request instead of the
        deploy after the merge.
      </P>

      <H3>Statuses</H3>
      <P>Every status is a word beside its colour.</P>
      <DataTable
        head={['Status', 'What it means']}
        rows={[
          ['Queued', 'Waiting for a GitHub machine, or for an earlier run of the same group to finish'],
          ['Waiting', 'Waiting for an approval on GitHub'],
          ['Running', 'Running now'],
          ['Passed', 'Every job passed'],
          ['Failed', 'A job failed'],
          ['Timed out', 'A job ran past its time limit'],
          ['Could not start', 'GitHub could not start it: the workflow file may be broken'],
          ['Cancelled', 'Stopped before it finished'],
          ['Skipped', 'Nothing in it needed to run'],
          ['Looks stuck', 'Shown beside a run not finished after its tool\u2019s time limit (CI and the builds 40 minutes, the simulator 30, the Android build 75)'],
        ]}
      />

      <H3>Runs</H3>
      <P>
        Every run, newest first, 50 at a time (<strong>Show older runs</strong> for more). Each row
        shows its status, its title (the commit message or pull request), the tool, its run number,
        branch, pull request, how it started and who started it, how long ago and how long it took,
        and its one-line result: CI&apos;s counts (&ldquo;1,612 passed, 1 failed, 3
        skipped&rdquo;), the installers&apos; checks by PowerShell (&ldquo;powershell: 48 of 48
        passed; pwsh: 48 of 48 passed&rdquo;, Windows PowerShell 5.1 and PowerShell 7), the simulator&apos;s &ldquo;2 scenarios: 2
        passed&rdquo;, or for the other tools &ldquo;All 6 jobs passed&rdquo; and &ldquo;Failed at
        Tests in API tests (part 2 of 4)&rdquo;.
        Filter by <strong>Tool</strong>, <strong>Status</strong> (with <strong>Not
        finished</strong> and <strong>Looks stuck</strong>), <strong>Branch</strong> (type it and
        tap Show) and <strong>Forks</strong>. The filters are in the page&apos;s address, so a
        filtered list can be shared.
      </P>
      <P>
        A run from someone else&apos;s copy of the repository (a fork) is <strong>counted
        only</strong>: its status, commit and times are kept, never its branch, title, who started
        it, jobs, log or result, and it is never mailed about. Forks are hidden unless you pick
        <strong> Show runs from forks</strong>; the list says how many there were in the last 30
        days.
      </P>

      <H3>A run</H3>
      <P>
        Tap a run to open it. It shows its status and what it means, the result or how far it has
        got, how it started, the branch, the commit and the pull request (links to GitHub), when it
        started and finished and how long it took. <strong>Jobs and steps</strong> lists each job
        with its status and time; a failed or running job opens to show its steps, and any job opens
        with a tap. <strong>Show the end of its log</strong> reads the job&apos;s log from GitHub
        there and then and shows its last 256 KB as plain text; <strong>On GitHub</strong> opens the
        whole log there. A job still queued or running has no log yet (the button shows once it
        has finished), and a skipped job has none. GitHub keeps logs for 90 days. A job with no
        steps says &ldquo;No steps yet&rdquo; while it waits, and &ldquo;GitHub recorded no steps
        for this job&rdquo; once it has finished. Back from a run goes to where you came from: the
        Runs tab with its filters, or the Tools tab. The simulator&apos;s runs add a table of its
        scenarios: passed or failed, the checks that passed, mismatches (the first few, with what
        was expected), the p95 time and the seed. A run still going is read again every 15 seconds.
      </P>

      <H3>A CI run&apos;s test results</H3>
      <P>
        Every test step of CI (the API tests&apos; four parts and the sweep, the shared, hub and
        simulator unit tests, and the Tests list&apos;s own tests) ends its log with one line of
        results, which the page reads when the run finishes. A CI run&apos;s page then shows
        <strong> Test results</strong>: a row per step with how many passed, failed and were
        skipped, its files and how long it took. Below it:
      </P>
      <DataTable
        head={['Part', 'What it shows']}
        rows={[
          ['Failing tests', 'Each failing test (up to 100) with its file, the line the error came from, the step and its error. A test that failed in a before or after hook, or in its describe block, says so; a file that failed outside its tests shows Did not run with its real error. Tap the file to open it on the Tests tab with the test marked'],
          ['Results incomplete', 'Files that reported fewer tests than they hold: the step stopped before the end of the file'],
          ['No results from', 'A job whose results could not be read, and why: it printed no result line (cancelled, or stopped before its tests), its line was too long or not the shape expected, or its log could not be fetched'],
          ['Skipped and to do', 'Tap to list the tests that were skipped or marked to do, with their reasons'],
        ]}
      />
      <P>
        The job&apos;s own status stays the truth for passed or failed: the results say which
        tests, never whether the run passed. A run that is run again starts its results again.
        Only runs on <strong>main</strong> set each test&apos;s last result on the Tests tab; a
        pull request&apos;s results show on its own page only. Results are kept 30 days.
      </P>

      <H3>The installers&apos; checks</H3>
      <P>
        The venue hub and Remote installer tests on Windows print a line for each of their checks.
        Their runs show <strong>The installer&apos;s checks</strong>: Windows PowerShell 5.1 and
        PowerShell 7, each with how many checks passed and the checks that failed, by what they
        check and the line of the test script (tap to open it on the Tests tab). When a script
        stopped before its end, it says so: the checks after the one it stopped on did not run.
      </P>

      <H3>Mail</H3>
      <P>
        Every platform admin is mailed when something changes, never for each run. A tool&apos;s or
        a deploy&apos;s change counts only runs on <strong>main</strong> (not pull requests) that
        finished after the key was saved. A run that looks stuck is mailed on any branch, pull
        requests too, with the subject &ldquo;Looks stuck&rdquo;, the tool and its run number.
        Runs from forks are never mailed about. A failed deploy&apos;s mail says the server may be
        part-way through it: open the run to see the step it stopped at, and check the live site.
      </P>
      <DataTable
        head={['When', 'How often']}
        rows={[
          ['A tool fails on main after passing', 'Once when it flips, and once when it passes again'],
          ['A deploy fails', 'Every failed deploy, and the next deploy that passes'],
          ['A run looks stuck', 'Once per run, on any branch'],
          ['The key expires within 14 days', 'Once per key'],
          ['A workflow is switched off on GitHub', 'Once each time it is switched off'],
        ]}
      />

      <H3>When something is wrong</H3>
      <P>
        If GitHub refuses a read (a key that has expired or was revoked, or GitHub down), the tabs
        show the error in red and when GitHub was last read; runs are not marked stuck while
        GitHub cannot be read. If GitHub&apos;s hourly limit is reached, reading stops until it
        resets, and the page says when. Settings shows when GitHub was last read, and how many
        reads are left this hour. A finished run whose result cannot be read yet (GitHub has not
        stored the log, or did not answer) says so and is tried again on the next reads, about ten
        minutes in all, before it shows why. A run GitHub no longer has (deleted there) is shown
        as Cancelled.
      </P>
      <P>
        Links: <Mono>/testing/tools</Mono>, <Mono>/testing/runs</Mono> (with its filters, for
        example <Mono>/testing/runs?tool=ci&amp;status=failed</Mono>), a run at
        <Mono> /testing/runs/123</Mono>, and <Mono>/testing/settings</Mono>.
      </P>
    </section>
  )
}
