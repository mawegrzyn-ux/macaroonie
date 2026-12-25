// src/pages/help/menu-engineering.jsx
// The Help page's "Menu engineering and scenarios" section (inventory phase
// 7a, 27 Nov 2026): Menu margins' Engineering tab (stars, plough-horses,
// puzzles and dogs from what sold) and Scenarios tab (price and cost changes
// at the real mix, Push prices into a menu's draft), Pepper and the reports.
// Help.jsx gathers every file in this folder (except parts.jsx) and shows them
// by order, then id.
import { H2, H3, P, InfoBox, DataTable } from './parts.jsx'

export const id = 'menu-engineering'
export const label = 'Menu engineering and scenarios'
export const order = 376

export function Section() {
  return (
    <section id="menu-engineering" data-help="">
      <H2>Menu engineering and scenarios</H2>
      <P>
        Two tabs of <strong>Menu margins</strong> (main menu, under Stock) help you decide prices and what stays on
        the menu, from what your guests really buy: <strong>Engineering</strong> sorts each menu section&apos;s dishes
        into four kinds, and <strong>Scenarios</strong> lets you try price and cost changes and see what they would
        do to your cost % and gross profit before you change anything.
      </P>
      <H3>Engineering: stars, plough-horses, puzzles and dogs</H3>
      <P>
        Pick a venue (or every venue), a menu (or every menu) and the days (the last 28 to yesterday at first; the list
        beside them has <strong>This month</strong> too). Each section&apos;s dishes are judged against the other dishes of the
        same section on two things, from what really sold:
      </P>
      <DataTable
        head={['', 'Sells well (popular)', 'Sells little']}
        rows={[
          ['Earns at least the section\'s average per sale (profitable)', 'Star: keep it as it is and give it the best place on the menu', 'Puzzle: move it up the menu, rename or describe it better, or have staff suggest it'],
          ['Earns less', 'Plough-horse: look at its cost or its price (a cheaper ingredient, a smaller portion, a small rise)', 'Dog: consider taking it off, or rework it'],
        ]}
      />
      <P>
        <strong>Popular</strong> means the dish&apos;s share of the section&apos;s units sold is at least 70% of an
        equal share among the dishes of the section that sold in those days: where five dishes sold an equal share is
        20%, so a dish is popular from 14%. A dish on the menu that sold nothing in the days counts as one of its
        section&apos;s dishes (it lowers the share a dish needs) and is listed as <strong>Sold nothing</strong>: check
        it can be ordered, or take it off.{' '}
        <strong>Profitable</strong> means its gross profit per unit (what it took net of VAT and discounts, less what
        its recipe cost) is at least the section&apos;s average gross profit per unit sold. Pounds of margin decide it;
        the cost % is shown beside them.
      </P>
      <P>
        At the top are the four kinds with how many you have of each and what to do with them. Under them is one section at a
        time (pick another in its heading): each dish with its kind, <strong>what to do with it</strong> in a sentence, how many
        sold and the gross profit each made. Beside them the <strong>four boxes</strong> show the same dishes as a picture:
        across, the dish&apos;s share of what the section sold; up, its gross profit each; the dashed lines are where popular
        starts and the section&apos;s average. Tap a dish, in the list or the picture, for all its figures: its share, gross
        profit each and in all, what it took, its cost and cost %, with links to its margin now and its recipe. A section where
        nothing sold could be costed has no average: it shows a dash, never £0.00.
      </P>
      <InfoBox>
        A <strong>meal deal</strong> rung up as a deal (from its own button) counts as one dish of the section it sits
        in, by the deals sold: its gross profit is what the deal took less the cost of the dishes picked in it. The
        burger picked inside it adds nothing to your Mains: the till sold a deal. An <strong>automatic</strong> deal
        that the till, a kiosk or online ordering finds among dishes rung up one by one is different: the check keeps
        the burger, the fries and the drink as they were rung up and takes the deal&apos;s saving off them, like a
        promotion. So they count in Mains, Sides and Drinks, each at what it took after the saving (which lowers its GP
        per unit), and the deal has no units for them; <strong>How this is worked out</strong>, at the foot of the tab, names the menu&apos;s automatic deals.
        Units that couldn&apos;t be costed (a dish with no recipe, an option nobody has said
        what it adds, an item with no price) count for popularity but are left out of gross profit, never counted as free; the
        units of the same day that could be costed still count, at their share of what the day took. A dish none of
        whose units could be costed shows as <strong>Not costed</strong> and isn&apos;t in the picture.
        Open items typed in on the till, services and dishes no longer on a menu aren&apos;t engineered.
      </InfoBox>
      <P>
        Gross profit, cost % and the four kinds come from what the till took, so they need till reports view as well
        as Costing view; without it the tab shows units, shares and which dishes are popular.
      </P>
      <H3>Scenarios: what if?</H3>
      <P>
        <strong>New scenario</strong> (Costing manage) starts one, for the menu, venue and order type you were looking at: change
        them if you need to (a venue brings its supplier prices and its sales; every venue, the group&apos;s prices and every
        venue&apos;s sales). <strong>Sales, costs and notes</strong> has how many days of sales to use. Then{' '}
        <strong>Add a change</strong>, as many as you need. Each reads as a sentence: &quot;The price of every dish goes up by 5 %,
        rounded to the nearest 5p&quot;. It can be the price or the cost, of every dish, a section or one dish, up, down, or
        becoming a figure. Changes apply in order, each on top of the ones above it: drag the grip to change the order. Picking
        another menu asks first when some changes are for this one&apos;s sections or dishes, since they go.
      </P>
      <P>
        The figures follow as you change it, and the sentence at the top of the page says the answer: &quot;the cost goes from
        31.8% to 30.4% and you make £33.00 more gross profit&quot;. <strong>What it does</strong> has the cost % of
        everything that sold taken together, the gross profit and what was taken (with till reports view), and the cost, before
        and after. Under it every section lists each dish with how many sold, its price, cost, gross profit and cost %, with
        what each was. A dish with no cost is left out of both sides and named,
        never counted as free. A meal deal is costed at the dishes guests pick most in it and priced with what those
        picks add; a cost change for a dish picked in a deal reaches the deal too, and only that way (a cost change for
        the deal itself, or for its own section, says so). An automatic deal found among dishes rung up one by one
        counts as those dishes at their own prices, as promotions are left out here.
      </P>
      <P>
        <strong>Costs at</strong> works the figures out on standard prices, last paid or average paid, and is saved
        with the scenario: it opens at the one it was saved on. A meal deal&apos;s typical picks are the ones guests
        made at the scenario&apos;s venue (every venue&apos;s when it names none).
      </P>
      <P>
        <strong>Save the scenario</strong> keeps it; nothing on the menu changes. Leaving with changes not saved asks first. The
        tab lists the saved ones: tap one to open it, <strong>Copy</strong> it, or delete it (it asks again).{' '}
        <strong>Export CSV</strong>{' '}
        downloads every dish before and after with the totals. Anyone with Costing view can look; saving needs Costing
        manage.
      </P>
      <H3>Push prices</H3>
      <P>
        Once a scenario with price changes is saved, <strong>Push prices to the menu&apos;s draft</strong> (Costing manage
        and Menus manage) takes the place of Save. It first lists every price that will change, with where the menu is sold, and changes nothing
        until you tap <strong>Push 5 prices to the draft</strong>. A dish has one price on a menu, so its new price applies wherever that menu
        is sold; only the VAT differs by order type. A dish priced by its options (Small and Large) has those options&apos;
        prices changed as its own, never the option group&apos;s for every dish; extras keep their prices; a meal
        deal&apos;s own price changes, not what its picks add.
      </P>
      <InfoBox type="warning">
        Push prices only changes the menu&apos;s <strong>draft</strong>. Nothing goes live (tills, online ordering, the
        website, Deliveroo) until you publish the menu on the Menus page, now or at a date and time. If the draft already
        has other changes that aren&apos;t live, the preview says so: publishing puts those live too. A scenario works
        on the draft, so after a push its &quot;before&quot; is the new price.
      </InfoBox>
      <P>
        Each menu&apos;s dish is its own, so the same burger on the lunch and the dinner menu has two prices. The
        preview lists <strong>the same dishes on other menus</strong>: tick a menu to change its dishes of the same
        name (and its sections of the same title) in the same push. After a push, <strong>Undo</strong> puts every
        price back in the drafts where it is still what the push wrote; a price someone changed since is kept and
        listed. The next time you open Push prices, <strong>Undo that push</strong> does the same, and asks first.
      </P>
      <H3>Pepper and reports</H3>
      <P>
        Ask Pepper &quot;which dishes are dogs on the lunch menu?&quot; or &quot;what are my stars in Mains this
        month?&quot;: it reads the Engineering tab. Ask it to &quot;save a scenario with every price up 5% to the next
        10p&quot; and it shows the cost % and gross profit at the mix on a card before saving. &quot;Push the prices of that
        scenario&quot; shows every price now and after, and puts them in the menu&apos;s draft once you confirm (Costing manage and Menus
        manage); guests pay them only when the menu is published. If the scenario or the draft changed since the card, it refuses. Undo is on the Scenarios tab. Asked to change a saved scenario, it replaces its changes and keeps its
        venue, order type, days and notes unless you name new ones; the card lists anything else that will change. In Reports, <strong>Menu engineering</strong> (each venue engineered on its own sales) and{' '}
        <strong>Cost scenarios</strong> are subjects, and the starter <strong>Menu engineering this month</strong> lists
        every dish sold this month at each venue with its kind and what to do.
      </P>
    </section>
  )
}
