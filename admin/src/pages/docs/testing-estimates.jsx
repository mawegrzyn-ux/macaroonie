// src/pages/docs/testing-estimates.jsx
// The Docs page's "Estimates" section (the testing area, migration 431): the
// estimate files, the reader, test_estimates and the job that makes it, the
// route and the tab. Docs.jsx gathers every file in this folder.
import { H2, H3, P, Mono, Code, DataTable } from './parts.jsx'

export const id = 'testing-estimates'
export const label = 'Estimates'
export const order = 474.6

const SHAPE = `GET /api/platform/testing/estimates
{ commit, read_at, error, watch,
  rows: [{ name, day, area, title, estimate: { from, to } | null, buildMin, builtWith,
           model, effort, reviewRounds, findings, problems: [],
           pr, prUrl, fileUrl, mergedAt, toMergeMin, rounds, files, added, removed }] }`

export function Section() {
  return (
    <section id="testing-estimates" data-doc="">
      <H2>Estimates</H2>
      <P>
        Each piece of work has a file, <Mono>docs/claude/estimates/YYYY-MM-DD-area-slug.md</Mono>,
        written with the work and merged with it (<Mono>README.md</Mono> there). The Testing
        page&apos;s Estimates tab shows them against how long the work took. The files are the only
        place anything is written: the table below is made from them and never edited.
      </P>

      <H3>From the files to the table</H3>
      <DataTable
        head={['Part', 'What it does']}
        rows={[
          ['shared/testing/estimates.js', 'readEstimate(), the one reader of a file, and the tab\u2019s sums: foldTogether() (a piece timed with another adds its estimate to that one), estimateStats() and estimateSummary(). Middles, never averages'],
          ['scripts/testing/estimates.mjs', 'Prints the files; with json, every piece as a row: the files, the 355 before 28 Dec 2026 (estimates-earlier.json, never added to), and each one\u2019s pull request, merge and size from the checkout\u2019s own git history (mergedPulls()). A file belongs to the pull request that first brought it in'],
          ['services/testingEstimates.js', 'refreshEstimates(), called by the test-runs job every minute: only when the checked-out commit is new, under the Tests list\u2019s lease, it runs the script as a child process and writes test_estimates whole in one transaction. A read that fails keeps the rows, is kept in test_list.estimates_error and tried again after 10 minutes'],
          ['test_estimates (migration 431)', 'A platform table: no tenant_id, system mode. test_list.estimates_sha is the commit it was made at'],
        ]}
      />

      <H3>The route</H3>
      <Code>{SHAPE}</Code>
      <P>
        Platform admins only. <Mono>toMergeMin</Mono> and <Mono>rounds</Mono> come from
        <Mono> test_runs</Mono>: the first CI run recorded for the pull request, and how many commits
        CI ran on. They are null for one never recorded (no GitHub key saved then). The tab
        (<Mono>EstimatesTab.jsx</Mono>, <Mono>/testing/estimates?days=&amp;area=</Mono>) filters the
        rows and adds them up in the browser.
      </P>
    </section>
  )
}
