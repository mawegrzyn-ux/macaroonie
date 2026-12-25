// src/pages/help/price-creep.jsx
// The Help page's "Price creep and cost alerts" section (inventory phase 7b,
// 27 Nov 2026): the dishes a supplier price change took over their cost
// target or limit, on Menu margins, Home, rules, Pepper's why_cost_changed
// and the reports. Help.jsx gathers every file in this folder (except
// parts.jsx) and shows them by order, then id.
import { H2, H3, P, InfoBox, DataTable } from './parts.jsx'

export const id = 'price-creep'
export const label = 'Price creep and cost alerts'
export const order = 376.5

export function Section() {
  return (
    <section id="price-creep" data-help="">
      <H2>Price creep and cost alerts</H2>
      <P>
        A dish can creep past its cost target without anyone touching the menu: chicken goes up 12% on a price list and
        the platter that was on target is now over it. Macaroonie checks this every time a supplier price changes in
        the app, and tells you which dishes crossed their cost target or limit, by how much and why.
      </P>
      <H3>When it is checked</H3>
      <DataTable
        head={['A price changes when you', 'Where']}
        rows={[
          ['Add or edit a supplier price (its price or its pack size)', 'Items and prices, an item\'s supplier prices'],
          ['Give a venue its own price, or take it away', 'Items and prices, an item\'s venue prices'],
          ['Import a supplier\'s price list by product code', 'Items and prices, More, Update a supplier\'s prices'],
          ['Import items with their prices', 'Items and prices, More, Import'],
          ['Apply an invoice\'s prices after a delivery (for every venue or this venue)', 'Supplier orders, a delivery\'s Update the price list from the invoice'],
        ]}
      />
      <P>
        Only the dishes whose recipes use the item are looked at (also through prep recipes, such as a stock inside a
        soup, and the meal deals that hold those dishes), on your live menus, at each venue the price is for and each
        order type, at today&apos;s menu price. A dish that was at or under its target and is now over it, or was over
        its target and is now over its limit, is a <strong>cost alert</strong>. A trial run of an import or a price list
        changes nothing and makes no alert.
      </P>
      <P>
        A meal deal is judged at the dishes that give it its highest cost % (the top of its range on Menu margins), so
        its alert names what moved in those: in a &quot;choose a main&quot; deal, the chicken in the platter a guest can
        pick, even when the platter isn&apos;t the first choice. When a price list moves several items, the ones that
        went up are named first.
      </P>
      <InfoBox>
        A new menu price makes no alert, though it can take a dish over its target: that is picked up within the hour by the
        regular look at dishes over their cost target, so Home and your rules still hear about it.
      </InfoBox>
      <H3>On Menu margins</H3>
      <P>
        When dishes crossed and nobody has looked yet, a line across the top of <strong>Menu margins</strong> says so,
        for the venue picked (or every venue on the group&apos;s prices): &quot;4 dishes crossed 35% since 1 Dec:
        Chicken thighs up 12%&quot;. <strong>See them</strong> opens <strong>What price changes did</strong>, the last 90 days
        (further back when an alert nobody has seen yet is older): each dish with a sentence (&quot;Its cost went from 33.0% to
        36.2%, over its 35% limit&quot;), its venue and order type, what moved (each ingredient&apos;s cost per kg, litre or each
        before and after, and what that did to one serving), where the change came from and who made it. With Costing manage,{' '}
        <strong>Mark as seen</strong> on the line (it asks first) or at the foot of the list clears every one at the venue for
        everyone; the list keeps who saw each one.
      </P>
      <H3>Home, rules and Pepper</H3>
      <P>
        Home&apos;s <strong>dishes over the cost target</strong> card adds the same line and opens the list. If a new
        dish crosses after you skipped or finished the card, it comes back; marking the alerts seen doesn&apos;t bring
        it back. A rule such as &quot;when a dish goes over
        35%, tell the owner&quot; now tells at the moment of the price change instead of within the hour, and still only
        once for each crossing.
      </P>
      <P>
        Ask Pepper &quot;why did the chicken platter&apos;s cost go up since 1 November?&quot;: it compares what one
        serving costs now with what it cost that day, on the recipe as it was then and that day&apos;s supplier prices.
        It splits the change into what recipe changes did and what supplier prices did, lists the ingredients whose
        price moved and what each did to a serving, says what changed in each recipe since (&quot;Cheddar: 30 g to 40
        g&quot;), gives the cost % then at the menu price then and now at today&apos;s, and lists the cost alerts for
        the dish. For a meal deal it compares the dishes that give it its highest cost %, then and now, and says which
        they are. Changes made before recipe history started weren&apos;t kept: before a recipe&apos;s first kept
        version (dated at its last change before then) it is taken as that version, and Pepper says so.
      </P>
      <P>
        Tell Pepper &quot;I&apos;ve looked at the cost alerts for Soho, mark them seen&quot; (or one dish&apos;s) and its card lists
        each one before you confirm. That is for everyone, and can&apos;t be taken back. Snoozed alerts are left alone. Costing manage.
      </P>
      <H3>Which prices the alerts follow</H3>
      <P>
        On Menu margins, <strong>Cost targets</strong> has <strong>Price alerts</strong>. <strong>The list prices each venue
        orders at</strong> (the default) alerts when a supplier&apos;s price changes. The last price paid or the average price
        paid alerts on what you actually paid: a delivery booked in dearer than before, or a credit note or a refused
        return that changes what the stock cost. On a paid basis a supplier&apos;s price list alone makes no alert
        (nothing was paid yet). Home&apos;s dishes over target and rules about dishes over target follow the same
        prices, so they agree with the alerts.
      </P>
      <H3>More changes make an alert, and good news too</H3>
      <P>
        Besides a price typed in or a price list, an alert also comes from switching the usual supplier, switching a
        supplier price off or on or deleting it, and saving a recipe (more chicken in the platter). When a change takes
        a dish back under the line it had crossed, that is an alert too: its sentence says <strong>back under</strong>, and the
        line counts those apart (&quot;2 dishes back under&quot;).
      </P>
      <H3>Snooze and notes</H3>
      <P>
        In the list, <strong>Remind me later</strong> on an alert takes it off the line and Home until tomorrow, for a week or
        for a month (<strong>Show it again now</strong> brings it back). <strong>Add a note</strong> keeps what you found out
        (&quot;the supplier says it falls in January&quot;) with your name. Both need Costing manage, and both are for the whole
        group.
      </P>
      <H3>Reports and who sees what</H3>
      <P>
        In Reports, <strong>Cost alerts</strong> is a subject (ask for &quot;price rises&quot; or &quot;cost creep&quot;),
        and the starter <strong>Dishes that crossed the cost limit</strong> lists this month&apos;s so far. Cost alerts
        need Costing view; the supplier&apos;s name and pack beside a change need View on Supplier orders setup too.
      </P>
    </section>
  )
}
