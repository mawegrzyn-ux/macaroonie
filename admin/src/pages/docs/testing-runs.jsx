// src/pages/docs/testing-runs.jsx
// The Docs page's "Test runs from GitHub" section (the testing area,
// docs/TESTING.md Part 1, wave 1): the read-only key, the GitHub client, the
// tools, the test-runs job, the tables, the mail, the routes, the result line
// and the pages. Docs.jsx gathers every file in this folder (except parts.jsx)
// and shows them by order, then id.
import { H2, H3, P, Mono, Code, DataTable, InfoBox } from './parts.jsx'

export const id = 'testing-runs'
export const label = 'Test runs from GitHub'
export const order = 473

const RESULT = `TESTPLAT-RESULT {"kind":"sim","v":1,"scenarios":[{"name":"s1-small",
  "scenario":"friday-small","ok":true,"exit_code":0,"seed":"42","checks":[...],
  "failed":[],"mismatches":[],"mismatches_total":0,"timings":{...},"p95_ms":89.1}]}`

const STANDIN = `# a local stand-in for GitHub's API and its log storage, for the tests and
# the browser check: nothing here reaches GitHub
node scripts/testing/github-standin.mjs serve --port 3072 --scenario browser
# then start the API (or the harness) with, under NODE_ENV=test only:
GITHUB_API_URL=http://127.0.0.1:3072`

export function Section() {
  return (
    <section id="testing-runs" data-doc="">
      <H2>Test runs from GitHub</H2>
      <P>
        Wave 1 of the test platform: every run of the test tools&apos; GitHub workflows and of
        the deploy, recorded, followed, shown on the Testing page&apos;s Tools and Runs tabs and
        a run&apos;s page, and mailed to platform admins when something changes. It reads only:
        nothing starts a run (the owner&apos;s D4 (b), a read-only key). Design:
        <Mono> docs/TESTING.md</Mono> Part 1, sections 3 to 7.
      </P>

      <H3>The key: services/testingKey.js</H3>
      <P>
        One fine-grained key with Actions: Read-only on the repository, sealed in
        <Mono> platform_secrets</Mono> as <Mono>github_read_key</Mono> (its last four as the
        hint). <Mono>checkGithubKey()</Mono> lists the repository&apos;s workflows with it before
        saving and refuses: a key GitHub turns down (401), one that can&apos;t read Actions (403
        or 404), and one whose <Mono>x-oauth-scopes</Mono> hold any scope other than
        <Mono> read:</Mono> ones and <Mono>user:email</Mono> (a classic key with
        <Mono> repo</Mono> or <Mono>workflow</Mono>, say: <Mono>READ_SCOPES</Mono> in
        <Mono> api/src/testing/github.js</Mono>). With no such header nothing is refused on scopes: a fine-grained key sends none, and
        GitHub gives no way to read a fine-grained key&apos;s own permissions, so one given more than
        Actions: Read-only is accepted (Help&apos;s steps say to leave the rest at No access;
        outstanding 471).
        <Mono> saveGithubKey()</Mono> records the expiry from the
        <Mono> github-authentication-token-expiration</Mono> header and sets
        <Mono> watching_since</Mono> (mail counts only runs finished after it), clearing back-off,
        errors and ETags; <Mono>removeGithubKey()</Mono> clears them. The key is read through
        <Mono> githubKey()</Mono> (15 s cache) and never returned, logged or mailed. The PUT and
        DELETE routes add <Mono>platformAdminInPerson()</Mono> to
        <Mono> requirePlatformAdmin</Mono>, which also admits a platform admin&apos;s connector
        token.
      </P>

      <H3>The client: testing/github.js</H3>
      <P>
        Plain <Mono>fetch</Mono>, no SDK. The repository (<Mono>REPOSITORY</Mono> in
        <Mono> testing/tools.js</Mono>) and <Mono>https://api.github.com</Mono> are fixed in code;
        <Mono> GITHUB_API_URL</Mono> replaces the host only under <Mono>NODE_ENV=test</Mono>.
        <Mono> github(key)</Mono> gives <Mono>workflows()</Mono>, <Mono>runs(file)</Mono> (pages
        through the Link header, only next pages under this repository on the same host:
        <Mono> /repos/REPOSITORY/</Mono>, or GitHub&apos;s own <Mono>/repositories/&lt;id&gt;/</Mono>
        once that id is known to be this repository&apos;s, from a run&apos;s{' '}
        <Mono>repository</Mono> or one read of <Mono>/repos/REPOSITORY</Mono>; see{' '}
        <Mono>nextPage()</Mono> and <Mono>pageRepositoryId()</Mono>),
        <Mono> run(id)</Mono>, <Mono>jobs(runId, attempt)</Mono>, <Mono>jobLog(jobId)</Mono> and
        <Mono> check()</Mono>, with <Mono>meta</Mono> (rate left, the key&apos;s expiry). A 304
        to an ETag costs no rate. A 429, or a 403 with no rate left, a retry-after or a rate
        message, becomes <Mono>GitHubError</Mono> kind <Mono>rate</Mono> with its reset time.
      </P>
      <P>
        A log: the API answers 302 to a storage host; the client follows it by hand
        (<Mono>redirect: &apos;manual&apos;</Mono>) <strong>without</strong> the Authorization
        header, asks for <Mono>Range: bytes=-5242880</Mono>, and keeps only the last 5 MB as it
        reads (<Mono>readTail()</Mono>, at most 64 MB read), dropping a cut first line. Only this
        repository&apos;s runs are read; a fork&apos;s never.
      </P>

      <H3>The tools: testing/tools.js</H3>
      <DataTable
        head={['id', 'Workflow (from the registry suite)', 'Stuck after', 'Mail']}
        rows={[
          ['ci', 'ci.yml (suite database): every pull request, Sundays 06:41 UTC on main, and by hand', '40 min', 'on a change'],
          ['builds', 'the job builds of ci.yml (suite deploy-builds): rows made from CI\u2019s runs', '40 min', 'on a change'],
          ['deploy', 'deploy.yml (suite deploy), read only', '30 min', 'every failure, and the pass after'],
          ['sim', 'sim.yml (suite sim-nightly), result line kind sim', '30 min', 'on a change'],
          ['hub-windows', 'hub-windows.yml', '40 min', 'on a change'],
          ['remote-windows', 'remote-windows.yml', '40 min', 'on a change'],
          ['android-app', 'android-app.yml (suite player-native)', '75 min', 'on a change'],
          ['office-app', 'office-app.yml (suite office-bundle)', '30 min', 'on a change'],
        ]}
      />
      <P>
        <Mono>loadTools()</Mono> reads each tool&apos;s workflow and job from
        <Mono> scripts/testing/suites.json</Mono> and the workflow file, so it is written once:
        the job&apos;s display name (<Mono>jobNameIn()</Mono>, up to any expression in it) and
        whether it has <Mono>workflow_dispatch</Mono> (<Mono>hasDispatch()</Mono>). GitHub links
        are built from ids, never taken from an answer.
      </P>

      <H3>The job: test-runs</H3>
      <P>
        <Mono>api/src/jobs/test-runs.js</Mono> (label &ldquo;Test runs and the Tests
        list&rdquo;, every minute) runs <Mono>refreshTestList()</Mono> (C1) and then
        <Mono> pollRuns()</Mono> (<Mono>services/testingRuns.js</Mono>). With no key it does
        nothing. One cycle, under a three-minute lease in <Mono>test_github</Mono> (rule 16),
        taken for the key&apos;s generation (<Mono>key_gen</Mono>, raised by every save and
        removal of the key, read with it by <Mono>heldKey()</Mono>). Before each read of GitHub
        and before the notices, <Mono>hold()</Mono> renews the lease and throws{' '}
        <Mono>LeaseLost</Mono> when it is another process&apos;s, has run out or the key changed:
        the cycle then stops and writes nothing more. Its last write is conditioned on the lease
        and the generation too:
      </P>
      <DataTable
        head={['Step', 'What it does']}
        rows={[
          ['1. Workflows', 'Every 5 minutes, the repository\u2019s workflows and their state (active, disabled_manually, disabled_inactivity), with an ETag'],
          ['2. Runs', 'Each workflow\u2019s newest 20 runs with an ETag; older pages (up to 5) only while a page holds none already recorded. One row per (tool, run); a new attempt starts the row again (jobs, result, notices), an older attempt is ignored. A run whose head repository is not this one is a fork: status, commit and times only, never followed or mailed'],
          ['3. Follow', 'Up to 15 of this repository\u2019s runs, within 90 seconds (FOLLOW_BUDGET_MS): unfinished first. The run again when the list didn\u2019t carry it, its jobs and steps (kept short) and progress; once finished, the one-line result from the jobs, the tool\u2019s result line from its result job\u2019s log, and for CI the builds row from its builds job. The last write locks the row and is skipped when its attempt changed meanwhile'],
          ['4. Stuck', 'A run unfinished past its tool\u2019s time, on any branch, is marked stuck_at and mailed once (stuck_notified_at), subject \u201cLooks stuck: <tool>, run <n>\u201d. Not on a cycle whose GitHub read failed, and never a closed row (jobs_final)'],
          ['5. Changes', 'Runs on main (not pull_request or pull_request_target), passed or failed (timed out and could not start count as failed), newest per tool: a flip of the tool\u2019s state mails once. In one transaction per run, test_github is locked (FOR UPDATE), the run claimed (UPDATE ... WHERE notified_at IS NULL) and its tool\u2019s state written into tool_states; the mail goes after. A run superseded by a newer one, or finished before watching_since, is silent but still sets the state'],
          ['6. Workflows, key and age', 'A workflow switched off is claimed in test_github.workflows (notified_state, for this key_gen) before its mail; switched back on clears it. The key\u2019s expiry within 14 days mailed once per key, its day in en-GB words (mailDay()), only while the key the cycle read is still saved; runs older than 13 months deleted'],
        ]}
      />
      <P>
        A rate limit stops the cycle until GitHub&apos;s reset (<Mono>backoff_until</Mono>); any
        other failed read is kept in <Mono>poll_error</Mono> and the next cycle tries again. One
        run that can&apos;t be read is marked with its error and the rest go on: a run GitHub
        answers 404 for is closed (an unfinished one as <Mono>cancelled</Mono>, with its builds
        row); a finished run whose result log GitHub hasn&apos;t stored yet (a 404 within 30
        minutes of its end, a 5xx or a network error) is tried again on the next cycles,
        counted in <Mono>test_runs.read_tries</Mono>, and closed with its error after{' '}
        <Mono>READ_TRIES</Mono> (20). A new attempt starts the count again. Mail goes to every
        active <Mono>platform_admins</Mono> email through <Mono>sendEmail()</Mono> with the
        platform&apos;s own credentials, every text escaped.
      </P>
      <DataTable
        head={['GitHub', 'Status']}
        rows={[
          ['queued, requested', 'queued'],
          ['pending', 'queued, waiting_reason: an earlier run of the same group'],
          ['waiting, action_required', 'waiting'],
          ['in_progress', 'running'],
          ['completed: success, neutral', 'passed'],
          ['completed: failure', 'failed'],
          ['completed: timed_out', 'timed_out'],
          ['completed: cancelled', 'cancelled'],
          ['completed: skipped, stale', 'skipped'],
          ['completed: startup_failure', 'could_not_start'],
        ]}
      />

      <H3>Tables (migration 374)</H3>
      <DataTable
        head={['Table', 'What it holds']}
        rows={[
          ['test_runs', 'One row per tool and GitHub run (UNIQUE (tool, gh_run_id)): attempt, run number, fork, trigger, actor, branch, sha, pull request, title, status and waiting_reason, GitHub\u2019s own status and conclusion, progress, jobs (with steps) and whether they are final, created, started and finished times, stuck_at and stuck_notified_at, result (jsonb) and result_line, error, read_tries (failed reads of a finished run\u2019s result), notified_at and notice. Kept 13 months.'],
          ['test_github', 'One row (id 1): watching_since, the key\u2019s expiry and when it was mailed, key_gen (the key\u2019s generation), the lease, polled_at, poll_error, backoff_until, rate_remaining, the ETags, the workflows with the state last mailed, and tool_states (each tool\u2019s state on main and the run that set it).'],
        ]}
      />
      <P>
        Platform tables: no <Mono>tenant_id</Mono>, system mode only, behind
        <Mono> requirePlatformAdmin</Mono>. Reports leave them out (the platform&apos;s line in
        <Mono> api/src/reports/catalogue/group.js</Mono>). C2&apos;s per-test tables,
        <Mono> test_file_results</Mono> and <Mono>test_failures</Mono>, are in the same file (see
        Results per test).
      </P>

      <H3>The result line</H3>
      <P>
        A tool&apos;s job may end its log with one line, read from the last 5 MB of the finished
        run&apos;s result job (<Mono>testing/resultLine.js</Mono>): the last
        <Mono> TESTPLAT-RESULT</Mono> line, at most 64 KB, JSON, of a kind in <Mono>KINDS</Mono>,
        normalised to the fields that kind knows (strings cut, lists capped). Anything else is
        ignored and the run says why in its error. Wave 1 has <Mono>sim</Mono>, written by
        <Mono> scripts/testing/sim-result.mjs</Mono> in <Mono>sim.yml</Mono>&apos;s step
        &ldquo;Result line for the Testing page&rdquo; (always exits 0). C2 adds
        <Mono> tests</Mono> (CI&apos;s test steps, a line per step) and <Mono>checks</Mono> (the
        Windows installers), described under Results per test.
      </P>
      <Code>{RESULT}</Code>

      <H3>Routes: /api/platform/testing</H3>
      <DataTable
        head={['Route', 'Returns']}
        rows={[
          ['GET tools', 'Each tool: name, about, workflow and job, how it starts, dispatch, its GitHub page, the workflow\u2019s state, its latest run, its latest finished run on main, its last 30 days (runs, passed, failed: toolFigures(), the trends\u2019 one count, finished non-fork runs made in the 30 days; forks, counted apart); and watch (key saved, polled_at, poll_error, backoff_until, rate left, watching_since).'],
          ['GET runs', 'Newest first, 50 a page (next is the next offset): tool, status (or unfinished, stuck), branch, forks (hide, show, only; hidden by default), offset. With forks_30_days and watch.'],
          ['GET runs/:id', 'A run with its jobs and steps, result, links (run, commit, pull request; none for a fork), duration_s (none while queued), stuck; and watch.'],
          ['GET runs/:id/log?job=', 'The job\u2019s log tail (256 KB, ANSI codes taken out) read from GitHub now: 403 for a fork\u2019s run, 409 while the job is unfinished (GitHub has no log until then), for a skipped job and with no key, 503 while backed off, 502 when GitHub fails or has no log (\u201ckept 90 days\u201d only for a job finished over 85 days ago).'],
          ['GET github-key', 'saved (hint, by, at) or null, expires_at, checked_at, watching_since, watch.'],
          ['PUT github-key', '{ key }: checked with GitHub, then saved sealed. In person only.'],
          ['DELETE github-key', 'Removes it. In person only.'],
        ]}
      />

      <H3>The pages</H3>
      <P>
        <Mono>admin/src/pages/Testing.jsx</Mono> holds the tab bar and picks the tab from the
        address: <Mono>/testing</Mono> and <Mono>/testing/tools</Mono> (<Mono>ToolsTab</Mono>),
        <Mono> /testing/runs</Mono> (<Mono>RunsTab</Mono>, filters in the query, a page at a
        time), <Mono>/testing/runs/:id</Mono> (<Mono>RunView</Mono>, asked again every 15 s while
        unfinished, the log on demand in a <Mono>pre</Mono> as text, offered only for a finished,
        not skipped job; its back link goes to the list it was opened from, the Runs tab with its
        filters or the Tools tab, passed in the link&apos;s state and kept only when it is a{' '}
        <Mono>/testing/</Mono> address), <Mono>/testing/tests...</Mono>
        {' '}(<Mono>TestsTab</Mono>, C1&apos;s) and <Mono>/testing/settings</Mono>
        {' '}(<Mono>SettingsTab</Mono>). <Mono>runWords.js</Mono> has every status&apos;s word and
        colour (never the colour alone) and <Mono>runParts.jsx</Mono> the badge, the GitHub link
        and <Mono>WatchNotice</Mono>, which says why nothing is recorded. The Settings tab shows
        an error with Try again when whether a key is saved can&apos;t be loaded, and the
        key&apos;s expiry in calendar days.
      </P>

      <H3>CI: the deploy&apos;s builds</H3>
      <P>
        <Mono>ci.yml</Mono>&apos;s job <Mono>builds</Mono> runs <Mono>npm run build</Mono> in
        <Mono> admin/</Mono> (the office, then the kiosk designer demo), then
        <Mono> node ../scripts/testing/bundle-size.mjs dist/assets 6291456</Mono> (the main
        bundle&apos;s size and room left; exit 1 at or over), then <Mono>npm run build</Mono> in
        <Mono> pos/</Mono>: what <Mono>deploy.yml</Mono> builds on the server, before the merge.
        No permissions, secrets or services.
      </P>

      <H3>Tests</H3>
      <P>
        Every test runs against a local stand-in, never GitHub:
        <Mono> scripts/testing/github-standin.mjs</Mono> answers the API&apos;s routes with
        pages, ETags and rate limits, and its storage server refuses any request that carries
        Authorization and honours a suffix Range. <Mono>api/test/testing-runs.test.mjs</Mono>{' '}
        (the job: following, re-runs, stuck, forks, the 5 MB tail, result lines, every mail once,
        the rate limit, retention, the lease lost mid-cycle, a key saved mid-cycle, tries while a
        log isn&apos;t stored, a deleted run, GitHub&apos;s <Mono>/repositories/</Mono> next
        links), <Mono>testing-runs-routes.test.mjs</Mono>{' '}
        (refusals, the key&apos;s checks and its in-person rule, filters, the log and when there
        is none) and
        <Mono> testing-runs-tools.test.mjs</Mono> (the tools from this checkout, the client&apos;s
        parts, the words); <Mono>scripts/testing/test/sim-result.test.mjs</Mono> for the result
        script.
      </P>
      <Code>{STANDIN}</Code>
      <InfoBox type="info">
        No GitHub key is in the repository or any test. Production needs one saved on the
        Settings tab by a platform admin.
      </InfoBox>
    </section>
  )
}
