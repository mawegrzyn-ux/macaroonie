// src/pages/help/feature-requests.jsx
// The Help page's "Feature Requests" section. Help.jsx gathers every file in this
// folder (except parts.jsx) and shows them by order, then id.
import { H2, H3, P, DataTable } from './parts.jsx'

export const id = 'feature-requests'
export const label = 'Feature requests'
export const order = 510

export function Section() {
  return (
    <section id="feature-requests" data-help="">
      <H2>Feature requests</H2>
      <P>
        <strong>Feature requests</strong> (Help in the menu) is one list for every restaurant group on
        Macaroonie. Press <strong>Ask for something new</strong>, say what you would like and what it would
        help you do. Every group sees it with your group&apos;s name, so leave out anything private.
      </P>
      <H3>Voting</H3>
      <P>
        Press <strong>Vote</strong> beside an idea you want too. Press it again to take your vote back. You have
        one vote for each idea. The ideas with the most votes stand at the top; <strong>Newest</strong> puts the
        latest first.
      </P>
      <H3>What became of it</H3>
      <P>
        <strong>Open</strong>, <strong>Built</strong> and <strong>Not going ahead</strong> sort the list. Tap an
        idea to read the whole of it and what we say about it.
      </P>
      <DataTable
        head={['It says', 'Meaning']}
        rows={[
          ['New', 'Sent. Nobody has looked at it yet.'],
          ['Being looked at', 'We are working out whether and how.'],
          ['Planned', 'It will be built.'],
          ['In progress', 'It is being built.'],
          ['Built', 'It is in the app.'],
          ['Not going ahead', 'It won\'t be built. What we say about it gives the reason.'],
        ]}
      />
      <P>
        Platform admins open an idea to say where it stands and what we say about it (every group reads that),
        and to put it on the Backlog.
      </P>
    </section>
  )
}
