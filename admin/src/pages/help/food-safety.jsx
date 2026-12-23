// src/pages/help/food-safety.jsx
// The Help page's "Food Safety Logs" section. Help.jsx gathers every file in this
// folder (except parts.jsx) and shows them by order, then id.
import { H2, H3, P, InfoBox, DataTable } from './parts.jsx'

export const id = 'food-safety'
export const label = 'Food Safety Logs'
export const order = 170

// ── FOOD SAFETY ─────────────────────────────────
export function Section() {
  return (
    <section id="food-safety" data-help="">
      <H2>Food Safety Logs</H2>
      <P>
        The <strong>Food safety</strong> page is your due-diligence record for each venue and day: fridge and
        freezer temperatures, deliveries, hot and cold holding, and cooking. The line under its name says how the
        day stands: how many temperatures are taken, how many dishes are still to check, and what needs an action.
        It says <strong>All clear</strong> only when something is logged, nothing is left and nothing is out of
        range. It opens on the venue&apos;s own today; the date button takes you to another day, and what you log
        there is kept on that day. If midnight passes while you are on it, it stays on the day you were doing and a
        line says a new day has begun: tap its button to go to the new day.
      </P>
      <H3>Tabs</H3>
      <DataTable
        head={['Tab', 'What it is']}
        rows={[
          ['Fridges and freezers', 'A tile for each check time, with every fridge and freezer in it and its safe range. Under them, The rest of the day says how holding, cooking and deliveries stand: tap one to open its tab.'],
          ['Deliveries', 'The form is always there, beside this week\'s deliveries. Untick anything that was wrong, give the temperature of chilled and frozen food, and say whether you accepted or rejected it. If something was wrong it asks what you did about it. Tap Save delivery. The list shows only what was wrong, or All fine. Tap one to change it.'],
          ['Hot and cold holding', 'The same tiles for each place food is kept hot or cold for service.'],
          ['Cooking', 'Tap the dish, set the temperature in its middle (75°C or hotter for 30 seconds), and tap Log it. Pick the session if it isn\'t the right one. A dish not on the list lets you type any name. Checked so far shows the day by session, with how many dishes each still needs. Tap one to correct it; deleting one needs Manage.'],
        ]}
      />
      <H3>Taking a temperature</H3>
      <P>
        Use minus and plus, or type in the box. It saves by itself a moment later. On a touch screen the box opens a
        keypad: the first number you tap replaces the one shown, and ± is for below zero. Its button waits until
        you have typed a temperature.
      </P>
      <DataTable
        head={['Under the box', 'What it means']}
        rows={[
          ['Not logged', 'Nobody has taken it yet. The box is dashed and starts at the low end of the safe range, only to give you somewhere to start from.'],
          ['Logged', 'It is saved.'],
          ['Out of range', 'It is saved, and needs someone to say what was done.'],
          ['Action noted', 'It was out of range and what was done is written under it.'],
          ['Not saved. Try again', 'It didn\'t reach the server. Tap it to send it again. Pick another venue or day first, and the page still says which fridge it was: go back there to try again, or leave it out.'],
        ]}
      />
      <InfoBox type="warn">
        The number in a box that says Not logged is only where the buttons start: it isn&apos;t a reading until you type
        one, tap plus or minus, or press Enter to log the number as it stands. Clicking in and out again logs nothing,
        and neither does scrolling the page.
      </InfoBox>
      <P>
        The cooking window starts at 75. Change it, or tap <strong>Log it</strong> if that is what you read. If you opened
        the wrong dish, tap <strong>Don&apos;t log it</strong> or Close: nothing is logged.
      </P>
      <P>
        With no check times a fridge or station has one reading a day. Take it again and the new temperature replaces the
        one shown, with who took it and when.
      </P>
      <H3>Out-of-range readings</H3>
      <P>
        A reading out of range saves like any other, so nothing stops you in the middle of a round. When there is one,
        a button at the top says <strong>Put 1 reading right</strong>, on every tab. It goes through them one at a time
        and asks what you did about each. <strong>Do this later</strong> leaves the rest waiting. Deliveries aren&apos;t in
        it: tap the delivery and write what you did there.
      </P>
      <H3>Setting it up (H&amp;S settings)</H3>
      <P>
        Everything the checks are made from is in <strong>H&amp;S settings</strong>, the button at the top of Food safety,
        Checklists and the H&amp;S Dashboard. Each venue has its own set-up: pick the venue at the top of the window.
        To add a fridge, open Fridges and freezers there and tap <strong>Add a fridge or freezer</strong>.
      </P>
      <DataTable
        head={['Section', 'What you set up']}
        rows={[
          ['General', 'No checks on days a venue is closed: one switch for every venue, for owners and admins. See Checklists, Closed days.'],
          ['Fridges and freezers', 'Each one with its safe range, in the order staff walk round (drag to move), and the check times when they are read. With no check times each is read once a day.'],
          ['Hot and cold holding', 'Each holding station (a bain-marie, a salad bar) with its safe range, and its own check times.'],
          ['Cooking', 'Cooking sessions: how many times a day cooking is checked and how many dishes each time. Dishes to tap: from your menus, your own list, or both. Dishes in the same group share a tab.'],
        ]}
      />
      <P>
        Lists save as you change them. Removing something asks first, and the readings already logged are kept.
        Deliveries need no set-up.
      </P>
      <InfoBox type="tip">
        Each kind of check can also be a widget on an <strong>H&amp;S Dashboard</strong>, beside a checklist on one screen.
      </InfoBox>
    </section>
  )
}
