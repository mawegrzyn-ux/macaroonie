// src/pages/help/hs-action-log.jsx
// The Help page's "H&S Action Log" section. Help.jsx gathers every file in this
// folder (except parts.jsx) and shows them by order, then id.
import { H2, H3, P, InfoBox } from './parts.jsx'

export const id = 'hs-action-log'
export const label = 'H&S Action Log'
export const order = 250

// ── H&S ACTION LOG ──────────────────────────────
export function Section() {
  return (
    <section id="hs-action-log" data-help="">
      <H2>H&amp;S Action Log</H2>
      <P>
        The <strong>Action log</strong> page is each venue&apos;s list of jobs to see to: repairs, records to renew,
        training, deep cleans. A job isn&apos;t tied to a day: it stays until someone ticks it off. The line under the
        page&apos;s name says how many there are to do, how many are late and how many are due today.
      </P>
      <H3>Adding a job</H3>
      <P>
        Tap <strong>Add a job</strong> and say what needs doing. You can also say how important it is (Low, Medium, High
        or Urgent), the day to do it by, who will do it, its category and any details, and add a photo. Tap a job to
        change it or to note how it is going.
      </P>
      <H3>Ticking off and finding jobs</H3>
      <P>
        Tick the box beside a job when it is done: it moves to <strong>Done</strong>, and who ticked it and when is
        kept. Untick it there to bring it back. <strong>To do</strong>, <strong>Done</strong> and <strong>All</strong> and the category
        list choose what you see. A job says <strong>Late</strong> once its day has gone, and <strong>Due today</strong> on
        the day itself.
      </P>
      <H3>Categories</H3>
      <P>
        There are four to start with: Repairs, Records, Training and Cleaning. People with Manage can tap{' '}
        <strong>Categories</strong> at the top to add, rename, delete or drag them into order. Deleting a job needs Manage too.
      </P>
      <InfoBox type="tip">
        The action log can also be a widget on the H&amp;S Dashboard, beside your checklists and temperature checks.
      </InfoBox>
    </section>
  )
}
