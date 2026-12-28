// src/pages/help/testing-estimates.jsx
// The Help page's "Testing: estimates" section: the Testing page's Estimates
// tab, for platform admins (docs/TESTING.md, migration 431). Help.jsx gathers
// every file in this folder (except parts.jsx) and shows them by order.
import { H2, H3, P, InfoBox, DataTable } from './parts.jsx'

export const id = 'testing-estimates'
export const label = 'Testing: estimates (platform admins)'
export const order = 537.5

export function Section() {
  return (
    <section id="testing-estimates" data-help="">
      <H2>Testing: estimates (platform admins)</H2>
      <P>
        The Testing page&apos;s <strong>Estimates</strong> tab shows how long each piece of work on
        Macaroonie was thought to take before it was started, and how long it took. Use it to judge
        the next estimate. Only platform admins see it, and there is nothing to fill in: it is read
        from the code within a minute of each deploy.
      </P>

      <H3>Reading the figures</H3>
      <P>
        Pick <strong>Last 30 days</strong>, <strong>Last 90 days</strong> or <strong>All</strong>, and
        one area or every area. The choice is kept in the page&apos;s address, so a link opens on the
        same figures.
      </P>
      <DataTable
        head={['What you see', 'What it means']}
        rows={[
          ['A build usually takes', 'The middle build as a share of its estimate. At 40%, an hour estimated is about 24 minutes. Over 100% means longer than thought.'],
          ['Against the estimate', 'How many pieces took longer than the most their estimate allowed, how many took less than the least, and how many were inside it.'],
          ['Opened to merged, usually', 'From a pull request opening to its merge: the checks and any waiting, on top of the build. A pull request with several pieces counts once.'],
          ['Each week, Each area', 'The same figures a week at a time, newest first, and an area at a time, the one with the most pieces first.'],
          ['Pieces of work', 'Each piece with its day, area, estimate, how long it took, its pull request and that pull request\u2019s size. Its notes opens what was slower or quicker than thought.'],
        ]}
      />
      <InfoBox type="info">
        The build is the work itself, with its own tests and notes. It leaves out the checks on GitHub
        and the time waiting for an answer.
      </InfoBox>

      <H3>When something is missing</H3>
      <P>
        <strong>None made</strong> means no estimate was written before the work started, so the piece
        is left out of the shares. <strong>Being built</strong> has no build time yet. The time from
        opened to merged needs the read-only GitHub key on the <strong>Settings</strong> tab, and is
        known only for pull requests checked since the key was saved. Work before 28 December 2026
        comes from the notes kept until then: its estimate, build and pull request, without the notes.
      </P>
    </section>
  )
}
