// src/pages/docs/testing-manual.jsx
// The Docs page's "Manual checks" section (the testing area, docs/TESTING.md
// Part 2, step C3; appendices C6 and C7): the registry's manual entries and
// the lister's check of them, migration 376, services/testingManual.js, the
// routes, private evidence, the changes since a check's last run, the sweep
// and the Manual checks tab. Docs.jsx gathers every file in this folder
// (except parts.jsx) and shows them by order, then id.
import { H2, H3, P, Mono, Code, DataTable, InfoBox } from './parts.jsx'

export const id = 'testing-manual'
export const label = 'Manual checks'
export const order = 474.5

const ENTRY = `{
  "id": "hub-printer-trial", "name": "Hub printer trial (POS.md, Trial 1)",
  "group": "manual", "kind": "manual", "status": "ready",
  "file": "hub/bin/test-print.js", "tool": "printer-trial",
  "command": "node hub/bin/test-print.js <printer-ip> --drawer",
  "needs": ["hardware"], "wipes": null, "runs": { "where": "by-hand", "trigger": "..." },
  "areas": ["hub", "till"],
  "proves": "The hub prints a kitchen ticket and a receipt on the venue's Epson ...",
  "steps": ["Find the printer's IP address: ...", "..."],
  "evidence": "A photo of the kitchen ticket and of the receipt. ..."
}`

const FORM = `POST /api/platform/testing/manual/hub-printer-trial/runs
Content-Type: multipart/form-data
  record   = {"result":"passed","tested_kind":"commit","tested":"<sha>",
              "place":"Epson TM-m30III at the test bench","notes":"..."}   (first)
  evidence = ticket.jpg      (up to 10 files, 10 MB each)
  evidence = receipt.png
-> 201 { run: {..., version}, due: { state: "pending", stale: true, ... } }

PATCH /api/platform/testing/manual/runs/7
  record   = {...the whole record, "version": "<run.version as loaded>",
              "keep": ["<file id>", ...], "confirm": true}
  evidence = another.png
-> 409 { code: "changed", error: "... corrected this run at 10:42, after this page loaded it ..." }`

export function Section() {
  return (
    <section id="testing-manual" data-doc="">
      <H2>Manual checks</H2>
      <P>
        Step C3 of the test platform: the checks a person does by hand, written in the registry,
        listed by the lister, and recorded on the Testing page&apos;s Manual checks tab by platform
        admins with up to 10 private evidence files a run, kept 13 months. Each check shows the
        merges on main into its areas since its last run, counted from the server&apos;s own git
        history, with no GitHub key. Design: <Mono>docs/TESTING.md</Mono> Part 2, appendices C6
        and C7; the owner&apos;s T5 (a) and T6 (a).
      </P>

      <H3>The registry: kind manual</H3>
      <P>
        The group <Mono>manual</Mono> (Manual checks, counted in suites) holds 13 checks of
        kind <Mono>manual</Mono>; it took the place of the five <Mono>trials</Mono> entries, which
        became checks (the printer trial, the two parked till and hub trials, the Android
        hub&apos;s seven trials as one check, and ordering on real phones), with report timings,
        the simulator&apos;s acceptance, the two phone apps, a browser check of a change, and the
        three live checks that write a JSON or text file (Pepper&apos;s evaluation, the smart
        report check, the forecast notes check).
      </P>
      <Code>{ENTRY}</Code>
      <DataTable
        head={['Field', 'What it is']}
        rows={[
          ['status', 'ready, parked (waiting on the work it checks), to-write (its steps are not written yet) or not-built (what it checks is still to be built)'],
          ['proves, evidence', 'What a pass shows, and the evidence a run should carry (and what goes in Where)'],
          ['steps', 'Sentences, in order; backticks mark code. A ready or parked check must have them'],
          ['tool', 'The registry suite it runs (printer-trial, sim-scenarios, browser-checks, pepper-eval ...), linked from the check'],
          ['areas, paths', 'The areas (areas.json) and path globs whose changes make it due; notCounted says why a check counts none (a browser check of any change)'],
          ['file, match', 'The file it runs or where it is written up: one row of test_cases of kind manual on it, at the match\u2019s line when it has a match'],
        ]}
      />
      <P>
        <Mono>manualProblems()</Mono> in <Mono>scripts/testing/catalogue.mjs</Mono> puts a check
        that is wrong under <strong>not listed</strong>, so <Mono>catalogue.mjs check</Mono> fails
        the pull request: a status outside <Mono>MANUAL_STATUS</Mono>, no proves or evidence, no
        file, steps that are not sentences or missing on a ready or parked check, a tool that is no
        suite, an area not in <Mono>areas.json</Mono>, a path that matches nothing, no areas and
        no paths without <Mono>notCounted</Mono>, and any path its words name in backticks
        (<Mono>namedPaths()</Mono>, from a <Mono>cd dir &amp;&amp;</Mono> folder too) that is not in
        the tree. The list keeps each check&apos;s fields in <Mono>test_list.suites</Mono>
        (<Mono>manualFields()</Mono>), which the tab reads.
      </P>

      <H3>Tables (migration 376)</H3>
      <DataTable
        head={['Table', 'What it holds']}
        rows={[
          ['test_manual_runs', 'One recorded run: check_id, result (passed, failed, partly, could_not_run), tested_kind (commit, app, hub) and tested, place, notes (5,000 characters), evidence (jsonb: each file\u2019s id, the name it came with, size, type read from its content, ending), recorded_by_sub and recorded_by, recorded_at, corrected_by_sub, corrected_by and corrected_at. Kept 13 months'],
          ['test_manual_due', 'Each check\u2019s changes since its last run: head_sha and basis (what it was counted for: the listed commit, and a hash of the last run and the check\u2019s areas and paths), state (counted, never, no_areas, no_git, unknown_head, error), since_sha or since_at (by_date), at_least (the walk reached a shallow clone\u2019s cut), changes, merges (the newest 50: sha, subject, date), note (for an error, the line that says why), counted_at'],
        ]}
      />
      <P>
        The migration also deletes the old <Mono>trial</Mono> rows of <Mono>test_cases</Mono>,
        allows the kind <Mono>manual</Mono>, adds <Mono>test_list.manual_swept_on</Mono>, and
        clears <Mono>test_list.tried_sha</Mono>: the registry reaches the server before the
        migration runs, so the old processes&apos; job may have tried to list it against the old
        kind check, failed, and marked the commit tried; cleared, the first tick after the
        migration lists it.
        Platform tables: no <Mono>tenant_id</Mono>, read and written in system mode behind
        <Mono> requirePlatformAdmin</Mono>. Reports leave them out (the platform&apos;s own decision
        in <Mono>api/src/reports/catalogue/group.js</Mono>).
      </P>

      <H3>Routes: /api/platform/testing/manual</H3>
      <DataTable
        head={['Route', 'What it does']}
        rows={[
          ['GET manual', 'Every manual check in the registry\u2019s order: its fields, the last 20 runs with runs_total (mine on the caller\u2019s, version on each), due (headline in words, note, merges, stale while it waits to be counted again; pending when the count stored was made for another last run), the limits (files, bytes, keep_months, runs_shown, and what a file may be: endings, accept for the file picker, kinds in words, all from TYPES in the service), and checked_out (the commit the Record panel fills in). A check taken out of the registry still shows its runs (removed: true)'],
          ['POST manual/:check/runs', 'Record a run: 404 for a check not in the list before anything is read; an id is taken first so the files go straight into its folder; multipart (the record field first, then evidence files) or JSON alone; 201 { run, due }, due as stored (pending until the job counts it). A refused save removes the folder'],
          ['PATCH manual/runs/:id', 'Correct a run with the whole record (rule 13), the version the page loaded (versionOf(): corrected_at, or recorded_at) and keep, the ids of the files it keeps, each once; new files with it; at most 10 in all. A version that is not the run\u2019s now answers 409 changed (who corrected it, and when), checked before a file is read and again holding the row, so a page opened before someone else\u2019s correction never undoes it. Someone else\u2019s run needs confirm (409 confirm_needed). A keep id that is not the run\u2019s, or named twice, is a 422. Files it drops are removed after the row is saved'],
          ['DELETE manual/runs/:id', '{ confirm } as for a correction; the run and its folder go'],
          ['GET manual/runs/:id/evidence/:file', "One file: its stored type, content-length, inline for pictures and attachment otherwise (filename and filename*), cache-control private, no-store, nosniff, and content-security-policy default-src 'none'; sandbox. 404 for any id or name that is not the run\u2019s"],
        ]}
      />
      <Code>{FORM}</Code>
      <P>
        Every route is behind <Mono>requireAuth</Mono> and <Mono>requirePlatformAdmin</Mono>; the
        four that record, correct, delete or open evidence add <Mono>manualInPerson</Mono>
        (<Mono>platformAdminInPerson()</Mono>: never a connector token, never someone switched in
        on a shared device). Bodies are Zod (<Mono>RunRecord</Mono>, <Mono>Correction</Mono>),
        refused with 422 in words. A save never counts: it answers with its check&apos;s changes
        as stored (<Mono>manualDueOf()</Mono>, one check&apos;s row; pending after a new run or a
        correction), and the test-runs job counts them within a minute under the list&apos;s
        lease. A failure to read them answers <Mono>due: null</Mono>, never fails the save.
      </P>

      <H3>Evidence</H3>
      <P>
        <Mono>readRunForm()</Mono> reads the form with <Mono>@fastify/multipart</Mono>&apos;s
        <Mono> req.parts()</Mono> (files 10, parts 14, fields 4, 64 KB a field): the record is
        checked (who may save it, the run exists, how many files it keeps) before any file is
        read; each file is counted while it streams and refused past 10 MB, then checked by
        <Mono> checkEvidence()</Mono>: its name&apos;s ending must be one evidence can have, and
        its content is read (<Mono>evidenceKind()</Mono>: PNG, JPG, GIF and WebP by their magic
        bytes, <Mono>%PDF-</Mono>, then UTF-8 text with no NUL: JSON when it parses, plain text
        otherwise). Text saved as UTF-16 with its byte order mark (Windows PowerShell 5.1&apos;s
        <Mono> &gt;</Mono> writes it) is decoded and kept as UTF-8 (<Mono>fromUtf16()</Mono>).
        Text that opens as markup (a web page, an SVG or XML) is refused whatever it
        is named, and a name that disagrees with its content (an HTML file renamed
        <Mono> .png</Mono>, a PNG named <Mono>.pdf</Mono>) is refused; text named
        <Mono> .txt</Mono> that parses as JSON is kept as text. Each refusal names the file and
        says why (413 for count and size, 415 for type, 422 for an empty file). On any refusal the
        files that save wrote are removed.
      </P>
      <P>
        Files go to <Mono>services/privateStore.js</Mono>, the one place private files are kept:
        <Mono> PRIVATE_DIR/testing/manual/&lt;run id&gt;/&lt;uuid&gt;.&lt;ext&gt;</Mono>, made by
        <Mono> newRecordKey()</Mono> and checked against <Mono>RECORD_KEY</Mono> before a path is
        built (<Mono>recordKey()</Mono> answers null for a name that is not a uuid), so no stored
        or requested name reaches outside the folder. <Mono>removeRecord()</Mono> drops a
        run&apos;s folder; <Mono>recordFolders()</Mono> lists them for the sweep. The name a file
        came with is kept only to show and to name a download (<Mono>cleanName()</Mono>: no
        folders, no control characters, 120 characters).
      </P>
      <InfoBox type="warn">
        nginx takes 30 MB a request on <Mono>/api/</Mono>, so ten 10 MB files cannot go in one
        save: the panel keeps a save&apos;s files under 29 MB (<Mono>SEND_LIMIT</Mono> in
        <Mono> manualWords.js</Mono>) and says to add the rest with Correct (outstanding 490).
      </InfoBox>

      <H3>Changes since the last run</H3>
      <P>
        <Mono>changesSince()</Mono> runs <Mono>git log --first-parent --diff-merges=first-parent
        --name-only --no-renames</Mono> on the listed commit from the commit the last run tested
        (or from its date, when it tested an app or hub version or a commit the history does not
        have), asks the checkout&apos;s <Mono>scripts/check-areas.mjs which</Mono> for each
        file&apos;s areas, and counts the commits that touch the check&apos;s areas or match its
        paths. <Mono>--no-renames</Mono> lists both sides of a move, so a file moved out of an
        area counts for the area it left. A migration counts for the area in its name
        (<Mono>NNN_&lt;area&gt;_&lt;slug&gt;.sql</Mono>, rule 8), since the area map gives
        migrations none. A recorded commit is passed to git only when it is 4 to 40 hex digits;
        anything else is counted by date. GitHub&apos;s &ldquo;Merge pull request #N from
        ...&rdquo; is shown as the pull request&apos;s title and number.
      </P>
      <P>
        A commit tested on a pull request&apos;s branch is not on main&apos;s first-parent line:
        <Mono> branchJoin()</Mono> finds the merge that brought it in (the oldest commit on that
        line that has it in its history, from <Mono>rev-list --ancestry-path</Mono>, not with
        <Mono> --first-parent</Mono>, which never follows a merge&apos;s other parent) and counts
        that merge only for the files the branch changed after the tested commit (none when the
        branch&apos;s head was tested). On a shallow clone the commits it is cut at (its
        <Mono> shallow</Mono> file) are left out, since git shows each as adding the whole tree;
        a count whose walk reached one is <Mono>at_least</Mono> (&ldquo;At least 9
        changes&rdquo;, or &ldquo;No changes found since last run (the history is cut
        short)&rdquo; in grey). A walk that stays above the cut is exact.
      </P>
      <P>
        <Mono>refreshManualDue()</Mono> is called by the test-runs job each minute after
        <Mono> refreshTestList()</Mono>. When nothing moved it is three reads (the list, the last
        runs, the stored counts) and no write. A check is stale (<Mono>isStale()</Mono>, also the
        page&apos;s test) when it has no count, the listed commit or its last run changed (its
        <Mono> basis</Mono>), or a failed count (error, no_git) is 10 minutes old
        (<Mono>RECOUNT_MS</Mono>), so a failure is tried again without waiting for a deploy;
        its note is the line that says why (<Mono>failureWords()</Mono>: git&apos;s fatal line,
        Node&apos;s error line, a time-out). Then it takes the list&apos;s lease
        (<Mono>takeListLease()</Mono> in <Mono>testingList.js</Mono>, rule 16), drops the counts
        of checks no longer listed (only when there are some) and counts the stale checks with one
        git cache. <Mono>sweepManualRuns()</Mono> follows: one read of
        <Mono> test_list.manual_swept_on</Mono> a tick once the day is claimed, otherwise claimed
        once a day across processes by an upsert on it: runs recorded more than 13 months ago and
        their folders go, and folders no run points at once a day old (a save cut off half way).
        Each is caught on its own, so neither stops the list or the poll.
      </P>

      <H3>The page</H3>
      <P>
        The Manual checks tab (<Mono>/testing/manual</Mono>, a check at
        <Mono> /testing/manual/:check</Mono>) is <Mono>ManualTab.jsx</Mono>, with the panel in
        <Mono> ManualRecord.jsx</Mono> and the words in <Mono>manualWords.js</Mono>, in
        <Mono> admin/src/components/testing/</Mono>. The panel sends one FormData through
        <Mono> api.sendForm(method, path, fd)</Mono> (<Mono>admin/src/lib/api.js</Mono>); a
        picture opens inline through <Mono>api.blob()</Mono>, any other file downloads. Its first
        look at a file reads the API&apos;s limits (endings, accept, kinds), never a list of its
        own; a camera&apos;s <Mono>image.jpg</Mono> is renamed
        <Mono> &lt;check&gt; photo N.jpg</Mono> (<Mono>photoName()</Mono>). Any refused or lost
        save reads the runs again; a lost answer (fetch&apos;s TypeError, a 5xx with no words)
        says to check the runs before trying again (<Mono>refusalWords()</Mono>). A correction
        refused with 409 changed opens again on the run as it is now (the row keys the panel by
        <Mono> version</Mono>), with why. While any check waits to be counted the tab asks again
        every 20 seconds; a failed re-read keeps the page and any open panel and says so, with Try
        again. The Tests tab counts the group in checks, and a manual suite links to its check
        (<Mono>SuiteView.jsx</Mono>). Where a suite or check runs is <Mono>runsWords()</Mono> in
        <Mono> words.js</Mono>: a trigger that starts with its word (&ldquo;By hand ...&rdquo;) is
        shown once.
      </P>
      <P>
        Tests: <Mono>api/test/testing-manual.test.mjs</Mono> (the routes, every refusal, the
        three callers refused on each route, corrections on a version, UTF-16 text, evidence
        headers) and <Mono> api/test/testing-manual-due.test.mjs</Mono> (the count on temporary
        git repositories: a branch head tested, a moved file, a migration&apos;s name, a shallow
        clone exact and at least, no git; the job&apos;s refresh with no write when nothing moved
        and a failed count tried again; the sweep claimed once and read after);
        the lister&apos;s own in <Mono>scripts/testing/test/catalogue.test.mjs</Mono>.
      </P>
    </section>
  )
}
