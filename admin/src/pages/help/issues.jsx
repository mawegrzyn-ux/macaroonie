// src/pages/help/issues.jsx
// The Help page's "Issue Log" section. Help.jsx gathers every file in this
// folder (except parts.jsx) and shows them by order, then id.
import { H2, H3, P, DataTable } from './parts.jsx'

export const id = 'issues'
export const label = 'Report a problem'
export const order = 500

export function Section() {
  return (
    <section id="issues" data-help="">
      <H2>Report a problem</H2>
      <P>
        Something broken, or not working the way it should? Open <strong>Report a problem</strong> (Help in
        the menu), press <strong>Report a problem</strong> and say what is wrong in a few words. The Macaroonie
        team reads it, and the same page says what became of it. Everyone in your restaurant group who can
        open the page sees the group&apos;s problems.
      </P>
      <DataTable
        head={['On the form', 'What to put']}
        rows={[
          ['What is wrong?', 'One line, as you would say it: "The kitchen printer stopped at lunch".'],
          ['Anything that helps us find it', 'Which venue, when it started, and what you had just done. You can leave it empty.'],
          ['What is it?', 'Something is broken, It keeps happening, Something should work differently, or I need help or access.'],
          ['Who does it stop?', 'From Hardly anyone to Everyone, we can\'t trade.'],
          ['When do you need it?', 'When you can, This week, Today or Now.'],
        ]}
      />
      <P>
        The last two decide how pressing it is, and the form says which before you send it: Urgent, High
        priority, Normal priority or Low priority. You can&apos;t add a picture here yet.
      </P>
      <H3>What became of it</H3>
      <P>
        <strong>Open</strong> lists what is still to be sorted, <strong>Finished</strong> what is done. Tap a
        problem to read the answer.
      </P>
      <DataTable
        head={['It says', 'Meaning']}
        rows={[
          ['New', 'Sent. Nobody has looked at it yet.'],
          ['Seen', 'Someone has read it.'],
          ['In progress', 'Someone is working on it.'],
          ['Sorted', 'Done. The answer says how.'],
          ['Closed', 'Nothing more will happen with it.'],
        ]}
      />
      <H3>For platform admins</H3>
      <P>
        Open a problem to answer it: <strong>Where it stands</strong> and <strong>What became of it</strong>,
        which the restaurant group reads, with one Save. <strong>Put it on the Backlog</strong> makes an item on
        the development board from it. <strong>All restaurant groups</strong> lists every group&apos;s problems, with
        the group&apos;s name on each.
      </P>
    </section>
  )
}
