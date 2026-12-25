// src/pages/docs/price-creep.jsx
// The Docs page's "Price creep and cost alerts" section (inventory phase 7b,
// migration 315, 27 Nov 2026). Docs.jsx gathers every file in this folder
// (except parts.jsx) and shows them by order, then id.
import { H2, H3, P, Mono, InfoBox, DataTable } from './parts.jsx'

export const id = 'price-creep'
export const label = 'Price creep and cost alerts'
export const order = 256.5

export function Section() {
  return (
    <section id="price-creep" data-doc="">
      <H2>Price creep and cost alerts</H2>
      <P>
        Inventory phase 7b (<Mono>docs/INVENTORY.md</Mono> 8.2, 10.4; migration 315, 27 Nov 2026): every change of a
        supplier price works out the dishes whose recipes use the changed items, before and after, records those that
        crossed their cost target or limit (<Mono>cost_alerts</Mono>), and keeps <Mono>cost_target_states</Mono> by the
        hourly sweep&apos;s own function, so the rule trigger <Mono>dish_over_target</Mono> fires once whichever notices a
        crossing first. Menu margins&apos; banner and list, Today&apos;s dishes over target card, Pepper&apos;s{' '}
        <Mono>why_cost_changed</Mono>, the report subject Cost alerts. Area: recipes (the price change call sites are
        purchasing&apos;s, the state table stock&apos;s).
      </P>
      <H3>The hook</H3>
      <P>
        <Mono>priceChanged(tx, req, {'{'} quoteIds, venueIds, source, poId {'}'})</Mono> in{' '}
        <Mono>api/src/services/priceCreepSvc.js</Mono> (public), called after the write in the same transaction, in a
        savepoint (a failure is logged and never stops the price being saved). Call sites:
      </P>
      <DataTable
        head={['Route (purchasing)', 'source', 'Venues']}
        rows={[
          ['POST /api/inventory/items/:id/quotes', 'manual', 'every venue'],
          ['PATCH /api/inventory/quotes/:id (price or pack size changed)', 'manual', 'every venue'],
          ['PUT /api/inventory/quotes/:id/venue-prices', 'manual', 'the venues whose own price changed'],
          ['POST /api/inventory/price-update (not dry_run)', 'price_update', 'every venue'],
          ['POST /api/inventory/import (not dry_run)', 'import', 'every venue'],
          ['POST /api/purchasing/pos/:id/price-list', 'invoice (po_id)', 'the order\'s venue for venue prices only, else every venue'],
        ]}
      />
      <P>
        <Mono>priceCreep()</Mono>: the changed quotes&apos; items; <Mono>dishesUsing()</Mono> (the index: recipe lines
        using the items, up through the prep recipes holding them, to <Mono>recipe_links</Mono>) and{' '}
        <Mono>dealsHolding()</Mono> (<Mono>comboItemIds()</Mono>); with none on a live menu it stops there. Then{' '}
        <Mono>lockCostTargets()</Mono> (the sweep&apos;s advisory lock), taken before any price, history or state is read
        as the sweep takes it, so a price change running at the same time is costed only after it commits (never stale
        prices against the states it wrote). Then one costing ctx (<Mono>loadDishCosting()</Mono> with only the recipes those dishes and the deals&apos; choices need),
        the changed quotes&apos; price history (<Mono>historyFor()</Mono>) and <Mono>pricesAt(quotes, history, now,{' '}
        {'{'} strict: true {'}'})</Mono> for the prices before this transaction (its own rows carry its{' '}
        <Mono>now()</Mono>). At each venue (every live menu with no venue or the venue&apos;s, each active order type,{' '}
        <Mono>withOptions: false</Mono>, <Mono>menuMargins(..., {'{'} only {'}'})</Mono>): <Mono>keepCrossings()</Mono>{' '}
        (<Mono>services/stockFoodCostSvc.js</Mono>, under that lock) over <Mono>overTarget()</Mono> of the after rows, restricted to the dishes worked out, gives the rule events
        (kept on <Mono>req.costEvents</Mono>); <Mono>priceCrossings(before, after)</Mono> gives the alerts (the same
        <Mono> targetCrossings()</Mono> rule with the before side as what was kept), each with{' '}
        <Mono>dishMoves()</Mono>: the items one serving uses (<Mono>usageOf()</Mono>) whose cost per base unit moved,
        and the effect on a serving (their sum is the change in cost), rises first (<Mono>crossingMoves()</Mono>). A
        meal deal is banded at its highest cost %, so it is taken at the picks that give it on each side, not its
        typical picks: <Mono>priceCrossings()</Mono>&apos; <Mono>picks_before</Mono> / <Mono>picks_after</Mono>,{' '}
        <Mono>bandedPicks()</Mono> of the <Mono>dishMargin()</Mono> rows (<Mono>range.cost_pct_max_pick_ids</Mono>;{' '}
        <Mono>bandedPct()</Mono> is the cost % they give, the one <Mono>overTarget()</Mono> reads). <Mono>firesCostAlerts(app)</Mono>, an{' '}
        <Mono>onResponse</Mono> hook registered by <Mono>routes/inventory.js</Mono> and <Mono>routes/purchasing.js</Mono>,
        sends the events to <Mono>fireRulesLater()</Mono> once the change was answered with success.
      </P>
      <InfoBox>
        The price history (<Mono>inv_price_history</Mono>, migration 153) kept the pack price only; migration 315 adds{' '}
        <Mono>pack_base_qty</Mono> on each row (written from now on, a pack change being a row of its own; the latest
        company row of each price backfilled with its pack), so a cost per base unit can be read back at any moment. A
        quote made after the moment is left out; a quote with no row back then but some since is taken as it is now
        (<Mono>unknown</Mono>). Switching a price off, a usual supplier, a recipe or a menu price aren&apos;t in the
        history: the hourly sweep sees those (no alert).
      </InfoBox>
      <H3>Tables</H3>
      <P>
        <Mono>cost_alerts</Mono> (RLS forced): <Mono>venue_id</Mono> (cascade), <Mono>dish_id</Mono> (plain, no foreign
        key: the menu save re-inserts dishes), <Mono>name</Mono>, <Mono>menu_id</Mono>, <Mono>menu</Mono>,{' '}
        <Mono>section</Mono>, <Mono>order_type_id</Mono>, <Mono>order_type</Mono> (the worst), <Mono>old_cost_pct</Mono>{' '}
        (null: not costed then), <Mono>new_cost_pct</Mono>, <Mono>old_band</Mono>, <Mono>new_band</Mono> (watch |
        over), <Mono>threshold_pct</Mono> (the target or the limit crossed), <Mono>target_pct</Mono>,{' '}
        <Mono>limit_pct</Mono>, <Mono>source</Mono> (manual | import | price_update | invoice), <Mono>cause</Mono>{' '}
        (<Mono>causeWords()</Mono>, no money), <Mono>causes</Mono> jsonb (<Mono>[{'{'} item_id, name, base_unit,
        qty_base, before, after, pct, effect, quote_before, quote_after {'}'}]</Mono>), <Mono>po_id</Mono> (set null),{' '}
        <Mono>changed_by</Mono>, <Mono>day</Mono> (the venue&apos;s), <Mono>at</Mono>, <Mono>seen_by</Mono>,{' '}
        <Mono>seen_at</Mono>. <Mono>inv_price_history.pack_base_qty</Mono> (above).
      </P>
      <H3>Routes</H3>
      <DataTable
        head={['Route', 'Needs', 'What']}
        rows={[
          ['GET /api/cost-alerts ?venue_id &since &unseen &dish_id &limit', 'Costing view', 'Alerts newest first, alertSummary() over them as shown, sees_prices. A cause\'s quote_before / quote_after (supplier, pack, pack price) only with purchasing prices; the summary\'s top is { item_id, name, base_unit, venue_id, before, after, pct } (its move at one venue), never a supplier\'s price.'],
          ['GET /api/cost-alerts/summary ?venue_id', 'Costing view', 'The unseen ones: count, dishes, venues, threshold_pct, since, top ({ name, pct }), words ("4 dishes crossed 35% since 1 Dec: Chicken thighs up 12%"), newest_id, newest_at; latest_id, the newest alert seen or not.'],
          ['POST /api/cost-alerts/seen { ids } | { venue_id } | {}', 'Costing manage', 'Marks unseen alerts seen by the person, for everyone; 404 when an id isn\'t the group\'s. Pepper\'s mark_cost_alerts_seen (tools/costingChanges.js) sends the ids its card listed.'],
          ['GET /api/cost-alerts/why ?dish_id &venue_id &order_type_id &since', 'Costing view', 'whyCostChanged(): a live dish at the start of since (30 days back when left out; refused after today) against now, on the recipes as they were then (recipe_versions; one made since at its first version) and the menu live then: cost_then, cost_now, change, change_pct, from_recipes and from_prices (changeSplit()), cost_pct_then at the menu price then (price_then_pence, on_menu_then) and cost_pct_now at today\'s, items (itemMoves(), on today\'s recipe), no_history, recipes_changed (with changes, versionChanges()), recipes_no_history, uncosted, alerts. A meal deal: the cost, items and cost % at the picks with its highest cost % on each side (picks_then / picks_now, the dishes\' names), the price history of every dish it can hold.'],
        ]}
      />
      <H3>Home, Pepper, reports</H3>
      <P>
        Home (<Mono>services/opsToday.js</Mono>, shell&apos;s): the <Mono>costing</Mono> source&apos;s{' '}
        <Mono>dishes_over_target</Mono> card also reads <Mono>/api/cost-alerts/summary</Mono> as the person: with unseen
        alerts its detail ends with their words, its action is <Mono>/menu-margins?venue=&amp;alerts=1</Mono>, and its
        key carries the newest alert&apos;s id seen or not (<Mono>latest_id</Mono>: a new crossing brings a skipped or
        done card back; marking them seen leaves the key, so it stays done or skipped). No second card.
        Pepper: <Mono>why_cost_changed</Mono> (read, Costing view, <Mono>api/src/ai/tools/recipes.js</Mono>): the dish by
        name through <Mono>/api/recipe-links/names</Mono>, the route above, the moves in words; names, never ids.
        Reports: <Mono>recipes.cost_alerts</Mono> over <Mono>cost_alerts</Mono> (Costing view; open{' '}
        <Mono>/menu-margins?venue=:venue&amp;alerts=1&amp;alert=:id</Mono>), starter{' '}
        <Mono>dishes_crossed_cost_limit</Mono> (this month to date). Registry object <Mono>recipes.cost_alerts</Mono>.
      </P>
      <P>
        Admin: <Mono>components/recipes/CostAlerts.jsx</Mono> (lazy from <Mono>pages/MenuMargins.jsx</Mono>, across every
        tab, but not while a scenario or the targets are open): the line (<Mono>cost-alerts-banner</Mono>, Mark as seen with Costing manage, which asks: <Mono>cost-alerts-seen-ask</Mono>) and the drawer of the last 90
        days, or back to the summary&apos;s <Mono>since</Mono> when the oldest unseen alert is older (<Mono>?alerts=1</Mono>,{' '}
        <Mono>&amp;alert=</Mono> marks one; its Mark as seen, like the line&apos;s, posts <Mono>{'{'} venue_id {'}'}</Mono>:
        every unseen alert there; test ids <Mono>cost-alerts-*</Mono>, <Mono>cost-alert</Mono>). Rules: <Mono>shared/priceCreep.js</Mono> (<Mono>pricesAt()</Mono>,{' '}
        <Mono>dishesUsing()</Mono>, <Mono>dealsHolding()</Mono>, <Mono>itemMoves()</Mono>, <Mono>dishMoves()</Mono>,{' '}
        <Mono>priceCrossings()</Mono>, <Mono>crossingMoves()</Mono>, <Mono>moveWords()</Mono>, <Mono>causeWords()</Mono>,{' '}
        <Mono>alertSummary()</Mono>, <Mono>dayWords()</Mono>, <Mono>CREEP_SOURCES</Mono>, also the report&apos;s words);{' '}
        <Mono>menuMargins()</Mono>&apos;s <Mono>only</Mono>, <Mono>bandedPct()</Mono>, <Mono>bandedPicks()</Mono> and{' '}
        <Mono>perBaseText()</Mono> in <Mono>shared/costing.js</Mono>.
      </P>
      <H3>Inventory wave 5: the alerts&apos; basis, more sources, falls, snooze and notes (migration 402)</H3>
      <P>
        <Mono>costing_settings.alerts_basis</Mono> (<Mono>standard</Mono>, the default; <Mono>last</Mono>;{' '}
        <Mono>average</Mono>), saved whole with the targets by <Mono>PUT /api/menu-margins/settings</Mono>.{' '}
        <Mono>creepFollows(source, basis)</Mono> (<Mono>shared/priceCreep.js</Mono>) says which sources can move a cost
        on it: list-price sources (<Mono>manual</Mono>, <Mono>import</Mono>, <Mono>price_update</Mono>,{' '}
        <Mono>invoice</Mono>, <Mono>usual_supplier</Mono>, <Mono>price_off</Mono>) on standard only;{' '}
        <Mono>delivery</Mono> and <Mono>credit_note</Mono> on a paid basis only; <Mono>recipe</Mono> on every basis.{' '}
        <Mono>priceCreep()</Mono> costs at that basis (on a paid one, <Mono>loadPaidMany()</Mono> of{' '}
        <Mono>services/costingSvc.js</Mono>: each venue&apos;s stock ledger), and the hourly sweep and Home&apos;s
        dishes over target (<Mono>venueOverTarget()</Mono> in stock&apos;s <Mono>stockFoodCostSvc.js</Mono>) judge on it
        too, so <Mono>cost_target_states</Mono> never flap between bases.
      </P>
      <P>
        A change that isn&apos;t a price row (no history to read) passes a snapshot taken before it:{' '}
        <Mono>creepBefore(tx, tenantId, {'{'} source, itemIds, recipeIds, venueIds {'}'})</Mono> reads the items&apos;
        quotes and usual suppliers, the recipes, and on a paid basis what was paid at the venues ({'{'} skip: true {'}'}{' '}
        when the source can&apos;t move the basis); the route then calls{' '}
        <Mono>priceChanged(tx, req, {'{'} before, itemIds, recipeIds, venueIds, source, poId {'}'})</Mono>. Call sites:
        purchasing&apos;s <Mono>routes/inventory.js</Mono> (a quote switched off or on: <Mono>PATCH /quotes/:id</Mono>;{' '}
        <Mono>DELETE /quotes/:id</Mono>; <Mono>PUT /items/:id/preferred</Mono>), <Mono>routes/purchasing.js</Mono>{' '}
        (<Mono>receiveInto()</Mono>: a delivery booked in or corrected, with or without an order),{' '}
        <Mono>routes/purchaseReturns.js</Mono> (<Mono>/returns/:id/credit</Mono> and <Mono>/refuse</Mono>), and this
        area&apos;s <Mono>routes/recipes.js</Mono> (the whole save and <Mono>/active</Mono>; it now registers{' '}
        <Mono>firesCostAlerts()</Mono>, which also fires the allergen hook&apos;s rule events).
      </P>
      <P>
        <Mono>priceFalls(before, after)</Mono>: a dish over its target or limit before and in a lower band after is an
        alert with <Mono>direction</Mono> <Mono>down</Mono> (<Mono>new_band</Mono> may be <Mono>good</Mono>),{' '}
        <Mono>threshold_pct</Mono> the line it fell under. <Mono>alertSummary()</Mono> counts them apart (
        <Mono>back_under</Mono>, &quot;; 1 dish back under&quot;). New <Mono>cost_alerts</Mono> columns:{' '}
        <Mono>direction</Mono>, <Mono>basis</Mono>, <Mono>snoozed_until</Mono>, <Mono>snoozed_by</Mono>,{' '}
        <Mono>note</Mono>, <Mono>noted_by</Mono>, <Mono>noted_at</Mono>. Routes (Costing manage):{' '}
        <Mono>POST /api/cost-alerts/:alertId/snooze</Mono> <Mono>{'{'} until {'}'}</Mono> (a day after today, up to{' '}
        <Mono>SNOOZE_MAX_DAYS</Mono> 90; null wakes it) and <Mono>PUT /api/cost-alerts/:alertId/note</Mono>{' '}
        <Mono>{'{'} note {'}'}</Mono>. <Mono>loadCostAlerts(..., {'{'} unseen {'}'})</Mono> leaves out alerts snoozed past
        today, so the line and Home skip them. Test: <Mono>api/test/margins-prices.test.mjs</Mono>; shared{' '}
        <Mono>shared/test/marginsPrices.test.mjs</Mono>.
      </P>
    </section>
  )
}
