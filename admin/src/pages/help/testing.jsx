// src/pages/help/testing.jsx
// The Help page's "Testing" section: the Testing page's Tests tab, for
// platform admins (docs/TESTING.md Part 2, step C1). Help.jsx gathers every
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
        The <strong>Testing</strong> page lists every test and check Macaroonie has: the
        automated tests, the other checks the pipeline runs, the tools people run by hand, the
        test tools in the office and the trials written for real devices. Only platform admins
        see it. Open it from <strong>Testing</strong> in the sidebar's platform list, or search
        for it.
      </P>
      <InfoBox type="info">
        The list is read from the code at the commit the server has checked out. Nothing on it
        has been run: the page says what tests exist, not whether they pass. Results come later.
      </InfoBox>

      <H3>The header</H3>
      <P>
        The header names the branch and commit the list was made from (&ldquo;At main 1a2b3c4,
        checked out on the server&rdquo;), how long ago it was made and the day the code was
        committed. Then the totals: the automated tests and their files, split into unit tests
        and API tests, then the other groups. When the server has checked out a newer commit, a
        line says its list is being made; it shows within a minute. If the list could not be made,
        the header says why and keeps the last one that could. A file the list cannot place is
        named under <strong>not listed</strong>: the pull request check fails on the same thing.
      </P>

      <H3>Groups and suites</H3>
      <DataTable
        head={['Group', 'What it holds', 'How it counts']}
        rows={[
          ['Unit tests', 'Node tests that need no database: shared rules, till rules, the venue hub, the simulator, the two phone apps, and the Tests list itself', 'Tests'],
          ['API tests', 'The API\u2019s own tests, on a database of their own', 'Tests'],
          ['Other pipeline checks', 'Checks in the GitHub workflows that are not node tests: the Windows installers, the nightly simulator, the builds, the deploy', 'Checks'],
          ['Run by hand', 'Tools developers and agents run: browser checks, simulator scenarios, the fake clock, Pepper\u2019s evaluation and others', 'Tools'],
          ['Office test tools', 'Test tools in the office for people at a group: Test data, the widget test, the kitchen test bench and others, each with its actions', 'Tools'],
          ['Device trials', 'Trials on real devices written in the design documents', 'Trials'],
        ]}
      />
      <P>
        Each suite shows where it runs (every pull request, some pull requests, nightly, on
        deploy, by hand or in the office), what it needs (Postgres and Redis, Windows, real
        hardware, a paid model) and whether it wipes a database. Tap a suite to open it.
      </P>

      <H3>A suite</H3>
      <P>
        A suite shows what it is, where and when it runs, the command that runs it, what it needs
        and the database it wipes, with its files below grouped by area. Each file shows its
        number of tests, its CI part for API tests (four parts, and the cross-tenant sweep on its
        own), whether it wipes its database before it starts, and its tags. Tap a file to see its
        tests.
      </P>

      <H3>A file</H3>
      <P>
        A file lists its tests in the order they are written, each with its line. A test made in a
        loop is one line, for example &ldquo;7 tests made in a loop&rdquo;, with the name it is
        made from: the names themselves come from a run. A test can carry a tag:
      </P>
      <DataTable
        head={['Tag', 'What it means']}
        rows={[
          ['near midnight', 'The file sells or opens a trading day, so its tests can behave differently near midnight'],
          ['closed days', 'The file reopens closed days'],
          ['may skip', 'The test skips itself when something it needs is missing, as the installer test does in CI'],
          ['skipped', 'The test is written as test.skip or test.todo, so it never runs'],
          ['only', 'The test is marked test.only, to run on its own'],
        ]}
      />
      <P>
        Tests taken out of a file in the last 30 days follow, each with the commit it was gone
        since. After 30 days they drop off the list.
      </P>

      <H3>Search and filters</H3>
      <P>
        Type at least two letters of a test&apos;s name or file and press <strong>Search</strong>.
        Names that start with the words come first; at most 50 show. Tap a result to open its file
        with the test marked, so a failing test&apos;s name from an email or a pull request leads
        straight to it.
      </P>
      <P>
        The chips narrow the list: <strong>Area</strong>, <strong>Runs</strong> (where it runs),
        <strong> Needs</strong> and <strong>Wipes a database</strong>. Tap a chip again, or
        <strong> Clear filters</strong>, to take it off. A suite keeps the area and wipes filters
        for its files.
      </P>

      <H3>Links</H3>
      <P>
        Every level has its own address, so a link can be shared: <Mono>/testing/tests</Mono> for
        the list (with its filters), <Mono>/testing/tests/api</Mono> for a suite, and
        <Mono> /testing/tests/api/api/test/core-moves.test.mjs</Mono> for a file.
      </P>

      <H3>Not on the page yet</H3>
      <P>
        Results per test, running anything from the page, recording a check done by hand, and
        adding a failing test to the backlog come in later steps. The views by area, by pipeline
        and of manual checks are not built yet.
      </P>
    </section>
  )
}
