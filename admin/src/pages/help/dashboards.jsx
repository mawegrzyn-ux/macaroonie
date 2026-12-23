// src/pages/help/dashboards.jsx
// The Help page's "Dashboards" section. Help.jsx gathers every file in this
// folder (except parts.jsx) and shows them by order, then id.
import { H2, H3, P, InfoBox, DataTable } from './parts.jsx'

export const id = 'dashboards'
export const label = 'Dashboards'
export const order = 190

// ── DASHBOARDS ───────────────────────────────
export function Section() {
  return (
    <section id="dashboards" data-help="">
      <H2>Dashboards</H2>
      <P>
        <strong>Dashboards</strong> (under Home in the menu) is for screens of your own. Tap{' '}
        <strong>Change the layout</strong>, then <strong>New dashboard</strong>, name it, and add cards from any area: a manager&apos;s screen might have today&apos;s checklists, the fridge temperatures, the
        week&apos;s cash and who is on. Each venue has its own dashboards. They are changed the same way as the H&amp;S dashboard.
      </P>

      <H3>Every dashboard can use every card</H3>
      <P>
        The H&amp;S, Cash and Rota dashboards take the same cards; <strong>Add a card</strong> lists the page&apos;s own kind first.
        So you can put who is on beside the fridge checks, or a checklist on the Cash dashboard. The tables under H&amp;S
        dashboard, Cash dashboard, Staff &amp; Rota and Stock say what each card shows.
      </P>
      <InfoBox type="info">
        A card only shows to people who can open its area. Add a card only lists cards from
        areas you have access to (for example cash cards need Cash-up, Tips to
        pay out needs Rota tips), and says how many it left out. If someone without access opens
        a dashboard that has one, the card says so instead of showing its figures.
      </InfoBox>
      <H3>Who sees each dashboard</H3>
      <P>
        A dashboard can be hidden from some roles, for example a managers&apos; one your supervisors don&apos;t need. Tap{' '}
        <strong>Change the layout</strong>, open its tab and tap <strong>Seen by</strong>. Untick the roles that shouldn&apos;t see
        it and save. A role you make later sees it until you untick it there.
      </P>
      <P>
        People who can change the layout still see every dashboard while they do, with a crossed-out eye on the hidden ones. Hiding a
        dashboard only tidies what each role sees: what its cards show still follows each area&apos;s own access.
      </P>

      <H3>The date bar</H3>
      <P>
        One date bar drives every card on the dashboard, and it changes with what's on it:
      </P>
      <DataTable
        head={['Cards on the dashboard', 'Date bar']}
        rows={[
          ['Only checks and checklists', 'One day. The arrows move a day; Today jumps back.'],
          ['Only cash and rota cards', 'One week. The arrows move a week; This week jumps back. The selected day is today (or the Monday in another week); tap a day in Days of the week or the rota grid to pick another.'],
          ['Both', 'The day and its week. The inner arrows move a day, the outer double arrows move a week. Cash and rota cards follow the week the day is in.'],
        ]}
      />
      <P>
        In every case, tap the date in the middle to pick any date from your device's calendar.
        On a closed day, a dashboard with H&amp;S checks on it shows the closed-day note (when
        H&amp;S follows opening days is on). The Action log and Allergy check don't depend on a date.
      </P>
      <P>
        These dashboards are on the desktop only. On the phone (ops.macaroonie.com) the{' '}
        <strong>H&amp;S dashboard</strong> tile shows your H&amp;S dashboards, and{' '}
        <strong>Today</strong> lists what needs doing.
      </P>
    </section>
  )
}
