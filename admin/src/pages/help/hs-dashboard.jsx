// src/pages/help/hs-dashboard.jsx
// The Help page's "H&S dashboard" section. Help.jsx gathers every file in this
// folder (except parts.jsx) and shows them by order, then id.
import { H2, H3, P, InfoBox, DataTable } from './parts.jsx'

export const id = 'hs-dashboard'
export const label = 'H&S dashboard'
export const order = 200

// ── H&S DASHBOARD ───────────────────────────────
export function Section() {
  return (
    <section id="hs-dashboard" data-help="">
      <H2>H&amp;S dashboard</H2>
      <P>
        The <strong>H&amp;S dashboard</strong> puts the checks you do on one screen, with one date bar over them: good for a
        tablet at the kitchen pass. It holds cards. Each card is a checklist, the temperature checks or anything else from the
        list below, and you log and tick right in it.
      </P>

      <H3>Dashboards and cards</H3>
      <P>
        Make as many dashboards as you like, each with a name; they are tabs under the page&apos;s name. Tap{' '}
        <strong>Change the layout</strong>, then <strong>Add a card</strong>. While you change the layout every card shows its
        name, its width and height, arrows to move it and a bin to take it off, and some have <strong>What it shows</strong>, with
        what the card can leave out. The dashboard has its columns, its name and
        who sees it above them. Each change is kept as you make it. Tap <strong>Done</strong> when it looks right. A tall card
        spans several rows, and shorter ones sit beside it. The health and safety cards are:
      </P>
      <P>
        <strong>Who can change a dashboard.</strong> <strong>View</strong> on the page (H&amp;S dashboard, Cash dashboard, Rota
        dashboard or Dashboards, in Roles and access) opens its dashboards and lets people work in the cards.{' '}
        <strong>Manage</strong> changes the layout. What someone can do inside a card comes from that card&apos;s own area: to
        log a temperature they need Use on Food safety, and to fill in the week&apos;s cash, Use on Cash-up.
      </P>
      <DataTable
        head={['Card', 'Shows']}
        rows={[
          ['Checklist', 'One specific checklist, ticked right on the dashboard. Tick all is beside its name; once every task is ticked it says All done (tap it to untick all).'],
          ['Temperature checks', 'The day\'s fridge and freezer readings, a tile for each check time.'],
          ['Delivery checks', 'Log a delivery, and this week\'s.'],
          ['Hot / cold hold checks', 'The day\'s hot and cold holding readings, a tile for each check time.'],
          ['Cooking / reheat checks', 'Tap the dish you cooked, then log its temperature.'],
          ['Action log', 'The full Action Log list (see below) for one venue.'],
          ['Allergy check', 'Read-only allergen and dietary search over a menu (see Menus, Allergens by dish). The menu picked is remembered on that device for each card.'],
        ]}
      />
      <P>
        Every card reads and writes the exact same data as the Food safety and Checklists
        pages: there&apos;s only one copy of each day's checks, the dashboard is just another
        place to see and log them.
      </P>
      <InfoBox type="tip">
        Use <strong>Full screen</strong> (top right) to hide the menu entirely: good
        for a wall-mounted or kitchen-pass tablet running one dashboard all day. On an iPad
        added to the home screen, Full screen fills the whole app window. Tap <strong>Leave full screen</strong> to go back.
      </InfoBox>
      <P>
        The dashboard tabs sit on the same row as the date selector. A dashboard always
        keeps the column layout you set up. On a narrower screen (for example an iPad held
        upright) the columns get narrower, so cards you placed side by side stay side by
        side. If a table inside a narrow card doesn't fit, scroll it sideways within the
        card.
      </P>
    </section>
  )
}
