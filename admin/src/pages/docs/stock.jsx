// src/pages/docs/stock.jsx
// The Docs page's "Stock" section (inventory phase 4a: the ledger, storage
// areas, stocktakes, adjustments; phase 4b: waste and its reasons, till voids
// marked wasted, transfers between venues; phase 5: usage from sales; phase 6a:
// stock periods and variance; phase 6b: food cost beyond the period; phase 9a: the forecast and suggested
// orders; wave 6: counts, waste and transfers). Docs.jsx gathers every file in this
// folder (except parts.jsx) and shows them by order, then id.
import { H2, H3, P, Mono, InfoBox, DataTable } from './parts.jsx'

export const id = 'stock'
export const label = 'Stock'
export const order = 257

export function Section() {
  return (
    <section id="stock" data-doc="">
      <H2>Stock</H2>
      <P>
        Inventory phase 4a (<Mono>docs/INVENTORY.md</Mono> 6.1 to 6.4, decisions D4, D10, D11; migrations 305 to 307,
        27 Nov 2026). The stock area (<Mono>docs/claude/areas/stock.md</Mono>): the ledger, stock on hand, storage
        areas, stocktakes and adjustments, the Stock page at <Mono>/stock</Mono> (module <Mono>stock</Mono>) and the
        phone&apos;s <Mono>/mobile/stock-count</Mono>. Stock on hand and counts (migration 287) moved here from
        purchasing. Phase 4b (migrations 308 and 309) added waste (with the till&apos;s voids marked wasted) and
        transfers between venues as further move sources, the Waste and Transfers tabs and the phone&apos;s{' '}
        <Mono>/mobile/stock-waste</Mono>; phase 5 (migration 311) usage from sales, below.
      </P>
      <H3>The rule: documents are the truth</H3>
      <P>
        Nothing stores a stock level. Each delivery booked in, approved count and adjustment is a move of one item at
        one venue, and <Mono>stockOnHand({'{ moves, at }'})</Mono> in <Mono>shared/stock.js</Mono> is the one rule:
        the last count (a count sets the quantity) plus every other move after it (signed, in the item&apos;s base
        unit). A move at the very moment of a count is inside it. <Mono>at</Mono> gives what stood at a moment (a
        count&apos;s expected figure). <Mono>runningBalance(moves)</Mono> gives the ledger&apos;s change and balance per
        move (null before the first count; a count&apos;s change is counted less the balance).{' '}
        <Mono>shared/procurement.js</Mono> re-exports <Mono>stockOnHand()</Mono> (the two files load each other, so{' '}
        <Mono>stock.js</Mono> never uses a procurement binding at its top level).
      </P>
      <P>
        <Mono>loadStockMoves(tx, tenantId, {'{ venueIds, itemIds, from, to, kinds, costs, exceptCountId, fold }'})</Mono> in{' '}
        <Mono>api/src/services/stockSvc.js</Mono> reads <Mono>MOVE_SOURCES</Mono>, a list of{' '}
        <Mono>{'{ kind, load }'}</Mono>: deliveries (received <Mono>purchase_order_lines</Mono>, base qty ={' '}
        <Mono>received_qty</Mono> x the line&apos;s own <Mono>pack_base_qty</Mono>, only lines in the item&apos;s base
        unit as it is now, at <Mono>received_at</Mono>), approved counts (lines added per item) and adjustments. Phase
        4b added waste, till voids and transfers there; callers didn&apos;t change. With <Mono>costs</Mono> each move gets{' '}
        <Mono>cost_per_base</Mono>: the price paid for a delivery (invoice price, else ordered), else{' '}
        the weighted average paid at the venue just before the move, carried through the ledger by{' '}
        <Mono>paidLedger()</Mono> / <Mono>paidLedgers()</Mono> in <Mono>shared/stock.js</Mono> (deliveries and
        transfers in with a cost weigh against the level on hand, never below zero; a return leaves at its{' '}
        <Mono>credit_per_base</Mono>: its share of the credit note by the credit expected, 0 when refused, what was
        paid while the credit is expected; counts, sales, waste and adjustments leave the average), else the last
        paid (inventory.paid-cost-follows-stock). <Mono>loadStockOnHand()</Mono>,{' '}
        <Mono>itemCostsAt()</Mono>, <Mono>costLookup()</Mono>, <Mono>countScope()</Mono>,{' '}
        <Mono>loadCountItems()</Mono> sit beside it. Since phase 5 <Mono>SALES_COUNTED</Mono> is true: usage from
        sales is a source too (kind <Mono>usage</Mono>), and every answer carries <Mono>salesNote()</Mono> (up to when
        sales are taken off: the last run, <Mono>salesTakenOff()</Mono>).
      </P>
      <P>
        <strong>Reading a long history</strong> (inventory.speed-at-scale): most moves are days of sales, so{' '}
        <Mono>fold</Mono> has the database add them up between the item&apos;s other moves (<Mono>true</Mono>, or up to
        a moment and day by day after it). On hand, a paid average and a period&apos;s opening come to the same, to four
        decimals. A folded move has no day, channels or cost, so what shows moves folds only to where its days start.{' '}
        <Mono>{'loadStockOnHand(..., { read })'}</Mono> hands over the moves it read, for{' '}
        <Mono>costLookup()</Mono>, <Mono>itemCostsAt()</Mono> and <Mono>pricesAt()</Mono> to take as{' '}
        <Mono>moves</Mono>. The stock reports read a venue at a time. Nothing stores a level.{' '}
        <Mono>api/test/support/scale/</Mono> makes a big group and times the pages, reports and jobs on it;{' '}
        <Mono>stock-fold.test.mjs</Mono> holds folded against day by day.
      </P>
      <H3>Tables</H3>
      <P>
        Migration 306: <Mono>stock_areas</Mono> (venue, name unique per venue ignoring case, <Mono>sort_order</Mono>),{' '}
        <Mono>stock_area_items</Mono> (area, item, <Mono>sort_order</Mono>; an item may be in several areas),{' '}
        <Mono>stock_key_lists</Mono> and <Mono>stock_key_list_items</Mono> (the group&apos;s), <Mono>stock_settings</Mono>{' '}
        (tenant: <Mono>second_person_approves</Mono>, <Mono>blind_count</Mono>), <Mono>stock_venue_settings</Mono>{' '}
        (venue: the count day, since wave 6 the rota in <Mono>stock_count_rota</Mono>, below),{' '}
        <Mono>stock_adjustments</Mono> (venue, item, <Mono>qty</Mono> and <Mono>unit</Mono> as typed, signed{' '}
        <Mono>qty_base</Mono>, <Mono>reason</Mono> required, note, <Mono>adjusted_at</Mono>/<Mono>_by</Mono>,{' '}
        <Mono>reverses_id</Mono> unique). <Mono>stock_counts</Mono> gains <Mono>kind</Mono> full | key,{' '}
        <Mono>status</Mono> draft | submitted | approved | cancelled (default draft), <Mono>key_list_id</Mono> and{' '}
        <Mono>key_list_name</Mono>, <Mono>areas_done</Mono> jsonb ({'{ area_id: { by, at } }'}), started, submitted,
        approved and cancelled by and at. <Mono>stock_count_lines</Mono> gains <Mono>area_id</Mono> (null outside an
        area), <Mono>entries</Mono> jsonb as typed (<Mono>[{'{ qty, unit, label, base_qty }'}]</Mono>),{' '}
        <Mono>confirmed_zero</Mono>, <Mono>counted_by</Mono>; one line per count, item and area (UNIQUE NULLS NOT
        DISTINCT). Existing counts became approved full counts with their lines as typed in the base unit. Every
        table has RLS enabled and forced. Migration 305: the module; 307: the menu link after Recipes.
      </P>
      <H3>Prep batches kept as stock (migration 414)</H3>
      <P>
        <Mono>stock_batches</Mono> (tenant, recipe, item, <Mono>held_from</Mono>, <Mono>held_until</Mono>; one open row a
        recipe) says when each prep recipe was kept. Its stock item is an <Mono>inv_items</Mono> row with{' '}
        <Mono>prep_recipe_id</Mono> (left out of Items and prices, imports, merges and recipe lines; a trigger refuses a
        supplier price on it). <Mono>stock_production</Mono> with <Mono>stock_production_items</Mono> is a batch made: the
        amount as typed and in the base unit, <Mono>cost</Mono> and <Mono>cost_per_base</Mono> (null when an ingredient has
        no price or couldn&apos;t be measured), <Mono>gaps</Mono>, <Mono>use_by</Mono>, who, undone, and the save key.{' '}
        <Mono>productionMoves()</Mono> in <Mono>stockSvc.js</Mono> gives the ledger its moves: <Mono>made</Mono> (in, a
        price paid like a delivery&apos;s, so the item has one weighted average) and <Mono>used_in_prep</Mono> (out).
      </P>
      <P>
        <Mono>services/stockBatchSvc.js</Mono>: <Mono>loadHolds()</Mono> and <Mono>heldAt(holds)(ctx, moment)</Mono> hand the
        cost engine what was kept at a moment (<Mono>ctx.held</Mono>), so <Mono>usageOf()</Mono>,{' '}
        <Mono>recipeUsage()</Mono> and <Mono>itemsOf()</Mono> stop at a held batch. Only what comes off stock sets it
        (usage, waste, tills&apos; voids, batches); recipe costs, margins, allergens and price creep never do. A held batch
        nobody has made yet is priced by its recipe (<Mono>batchCost()</Mono>). The usage forecast adds what went into
        batches to an ingredient&apos;s use. <Mono>routes/stockProduction.js</Mono>: <Mono>GET /venues/:id/production</Mono>,{' '}
        <Mono>POST .../production/preview</Mono> and <Mono>.../production</Mono> (Use), <Mono>POST
        /production/:id/undo</Mono>, <Mono>PUT /production/recipes/:id</Mono> (Manage, <Mono>{'{ keep }'}</Mono>). Report
        subject <Mono>stock.production</Mono>; <Mono>made</Mono> and <Mono>prepped</Mono> on Stock moves and Variance.
      </P>
      <H3>Food labels (migration 415)</H3>
      <P>
        <Mono>shared/foodLabels.js</Mono> is the whole rule: <Mono>dishLabel()</Mono> (a guest&apos;s: <Mono>can_print</Mono>{' '}
        only with nothing in <Mono>missing</Mono>), <Mono>readyLabel()</Mono> (the kitchen&apos;s, see below) and{' '}
        <Mono>labelOps()</Mono> (what prints). What is in one is <Mono>madeOf()</Mono> in{' '}
        <Mono>shared/allergenCheck.js</Mono>: the cost engine&apos;s walk with the allergen check&apos;s roll-up. The words
        come from <Mono>inv_quotes.ingredients_text</Mono> (saved with the product&apos;s allergens), the order from
        quantities and <Mono>inv_items.each_weight_g</Mono>; <Mono>inv_items.not_food</Mono> is left off.{' '}
        <Mono>writtenAs()</Mono> finds the allergens&apos; names in the words and adds in brackets one that isn&apos;t named.
        A text operation may carry <Mono>spans</Mono> (<Mono>[[start, length]]</Mono>), bold within the line in ESC/POS,
        Star and the preview (<Mono>wrapSpans()</Mono>); a hub from before it prints the same words, allergens in capitals.
      </P>
      <P>
        <Mono>routes/foodLabels.js</Mono>, under <Mono>/api/stock/venues/:id/labels</Mono>: <Mono>GET /pickers</Mono>,{' '}
        <Mono>POST /preview</Mono> (View), <Mono>POST /print</Mono> (Use): a <Mono>pos_print_jobs</Mono> row of kind{' '}
        <Mono>label</Mono> with a cut after each copy, refused (422 <Mono>label_incomplete</Mono>) while anything is
        missing. <Mono>queueLabel()</Mono> is the one place a label is queued.
      </P>
      <H3>How long food keeps, and its containers (migration 450)</H3>
      <P>
        <Mono>food_keeps</Mono>: the group&apos;s figure for an item or a prep recipe in a state (<Mono>ready_after_mins</Mono>,{' '}
        <Mono>keeps_mins</Mono>, <Mono>counted_from</Mono> start or ready, <Mono>end_of_day</Mono>, <Mono>top_up</Mono>), one
        per thing and state. A batch made keeps for <Mono>recipes.shelf_life_hours</Mono>, so <Mono>made</Mono> has none.{' '}
        <Mono>work_ready</Mono>: one row for each tray, tub or box at a venue, with the dates it was given, what it holds, what
        it was made from (<Mono>from_id</Mono>), its batch (<Mono>production_id</Mono>) and how it went (<Mono>ended_how</Mono>:
        used, thrown, undone). It also keeps its allergens as they were known when it was logged (<Mono>contains</Mono>,{' '}
        <Mono>may_contain</Mono>, <Mono>allergens_known</Mono>) and <Mono>not_after</Mono>, the date on its pack or of what
        it was made from, also when it has no use-by. Containers logged together share <Mono>log_id</Mono>; <Mono>save_key</Mono> on the first
        makes a repeated save answer with the same rows. It is no stock move and no ledger source reads it.
      </P>
      <P>
        <Mono>shared/foodKeeps.js</Mono> is the whole rule: <Mono>STATES</Mono>, <Mono>keepFor()</Mono>,{' '}
        <Mono>keepProblem()</Mono>, <Mono>keepWords()</Mono>, <Mono>datesOf()</Mono> (ready at, use by and where it came from;
        never later than a cap, and null rather than a guess), <Mono>goodUntil()</Mono>, <Mono>soonerProblem()</Mono> and{' '}
        <Mono>readyState()</Mono> (the word and tone of a row; today is the venue&apos;s trading day). What a label says is{' '}
        <Mono>readyLabel()</Mono> in <Mono>shared/foodLabels.js</Mono>: with <Mono>was</Mono> (the row printed again, or the one
        it was made from) its allergens are put together with today&apos;s, never fewer, and only known when both are.{' '}
        <Mono>services/stockReadySvc.js</Mono> reads the list and adds and ends a batch&apos;s containers.
      </P>
      <P>
        <Mono>routes/stockReady.js</Mono>, under <Mono>/api/stock</Mono>: <Mono>GET /keeps</Mono> (View), <Mono>PUT /keeps</Mono>{' '}
        and <Mono>DELETE /keeps/:keepId</Mono> (Manage); <Mono>GET /venues/:id/ready</Mono> (on the list, and gone in the last
        day), <Mono>GET .../ready/pickers</Mono>, <Mono>POST .../ready/preview</Mono> (View); <Mono>POST .../ready</Mono> (logs
        up to 30 containers, prints with a <Mono>printer_id</Mono>, answers <Mono>print_problem</Mono> when that printer
        can&apos;t), <Mono>.../ready/end</Mono>, <Mono>.../ready/reopen</Mono> (422 <Mono>undone</Mono> when its batch was),{' '}
        <Mono>.../ready/sooner</Mono> (a sooner use-by, on the rows) and <Mono>.../ready/:readyId/label</Mono> (Use). A
        batch&apos;s label is its containers&apos;: <Mono>/labels</Mono> is for dishes only.{' '}
        <Mono>POST .../production</Mono> takes <Mono>containers</Mono> (1). Report subject <Mono>stock.ready</Mono>.
      </P>
      <H3>Today&apos;s prep and thaw list (migration 451)</H3>
      <P>
        <Mono>work_levels</Mono>: how many containers of an item or a prep recipe in a state to have ready, the group&apos;s:{' '}
        <Mono>amounts</Mono> (seven, Sunday first), <Mono>need_at</Mono>, <Mono>days_before</Mono>, what one holds, and its
        station (<Mono>work_stations</Mono>). <Mono>work_level_venues</Mono>: one venue&apos;s own amounts and time in place of
        them, and the last typed count with the trading day it is for.
      </P>
      <P>
        <Mono>shared/prepList.js</Mono> is the rule. <Mono>prepLines()</Mono> finds the first day a thing can be ready for (its
        wait from <Mono>food_keeps</Mono>, or <Mono>days_before</Mono>) and any day after it whose own day to start is closed, a
        line each: what is wanted that day, what is there from the containers good past the time it is needed, less what
        the days before will use of those started in time for them, and what is left to make, in whole batches when the
        recipe&apos;s yield and the container&apos;s size can be compared. A count replaces the labels for its day, less what was
        tapped used or thrown away since, or has gone off. <Mono>key</Mono> is <Mono>todo</Mono>, <Mono>late</Mono>,{' '}
        <Mono>done</Mono> or <Mono>check</Mono> (nothing left to do, but <Mono>ready_late</Mono>, <Mono>wait_unknown</Mono> or <Mono>too_late</Mono>).{' '}
        <Mono>services/prepListSvc.js</Mono> loads the rows for it, every container of the things on the list.
      </P>
      <P>
        <Mono>routes/stockPrepList.js</Mono>: <Mono>GET /venues/:id/prep-list</Mono> and <Mono>GET /venues/:id/prep-levels</Mono>{' '}
        (View), <Mono>PUT /venues/:id/prep-list/:levelId/count</Mono> with <Mono>{'{ day, left }'}</Mono> (Use; 409{' '}
        <Mono>day</Mono> when the list has moved on), <Mono>POST /prep-levels</Mono>, <Mono>PUT</Mono> and{' '}
        <Mono>DELETE /prep-levels/:levelId</Mono>, and <Mono>PUT</Mono> and <Mono>DELETE /venues/:id/prep-levels/:levelId</Mono>{' '}
        for a venue&apos;s own (Manage). Nothing here logs food: a line is done by a batch or a label.{' '}
        <Mono>GET /venues/:id/today</Mono> has <Mono>prep</Mono>, which Today shows as one <Mono>prep_to_do</Mono> task.
      </P>
      <P>
        <Mono>GET /venues/:id/prep-levels/suggested</Mono> (View) is what sales suggest, a level each:{' '}
        <Mono>week</Mono> (seven, Sunday first, null for a weekday with no sales behind it),{' '}
        <Mono>days</Mono> (each open day to the end of next week, the weeks the nightly sales forecast keeps) and{' '}
        <Mono>why</Mono> when there is none (<Mono>size</Mono>, <Mono>not_kept</Mono>, <Mono>kept_lately</Mono>,{' '}
        <Mono>no_sales</Mono>). What each holds comes with it, so that one worked out for another size isn&apos;t shown. <Mono>loadSuggested()</Mono> reads{' '}
        <Mono>usageAhead()</Mono> in <Mono>services/stockForecastSvc.js</Mono>, which the suggested order is worked from too,
        and <Mono>suggestAmounts()</Mono> turns it into containers. No buffer is added. It never changes what is wanted.
      </P>
      <H3>Routes (/api/stock)</H3>
      <P>
        <Mono>routes/stock.js</Mono>: <Mono>GET /meta</Mono> (levels, settings, <Mono>me</Mono>),{' '}
        <Mono>GET /venues/:venueId</Mono> (every active item: on hand, last count, received and adjusted since,{' '}
        <Mono>units</Mono> and <Mono>default_unit</Mono>, areas, par, <Mono>low</Mono>, value with Costing view),{' '}
        <Mono>GET /venues/:venueId/items/:itemId/moves?from=&amp;to=</Mono> (the ledger, days at the venue).{' '}
        <Mono>routes/stockCounts.js</Mono>: <Mono>GET|POST /venues/:venueId/counts</Mono> (a draft by kind, 409{' '}
        <Mono>open_count</Mono> with its id while the venue has one; or a quick count with <Mono>lines</Mono>: a key
        count of those items, submitted, approved at once when the person may), <Mono>POST
        /venues/:venueId/key-counts</Mono> (the plain form), <Mono>GET|PATCH /counts/:id</Mono>,{' '}
        <Mono>PUT /counts/:id/lines</Mono> (one item in one area; no entries deletes it; FOR SHARE on the count),{' '}
        <Mono>POST /counts/:id/areas/:areaId</Mono>, <Mono>/submit</Mono> (<Mono>zero_item_ids</Mono> or{' '}
        <Mono>all_zero</Mono>; 422 <Mono>not_counted</Mono> with the items), <Mono>/approve</Mono> (Manage;{' '}
        <Mono>approvalProblem()</Mono>, 403 <Mono>second_person</Mono>), <Mono>/reopen</Mono>, <Mono>/cancel</Mono>,{' '}
        <Mono>GET /venues/:venueId/today?date=</Mono> (Today). <Mono>routes/stockSetup.js</Mono>: areas (create,
        rename, <Mono>PUT /venues/:venueId/areas/order</Mono>, <Mono>PUT /areas/:id/items</Mono>, delete: 409{' '}
        <Mono>area_in_count</Mono> while a draft or submitted count has lines there; lines of finished counts join
        the line outside an area), key lists, <Mono>GET|PUT /settings</Mono>, <Mono>PUT
        /venues/:venueId/settings</Mono>, adjustments and <Mono>POST /adjustments/:id/reverse</Mono> (the same
        quantity the other way, dated at the original&apos;s <Mono>adjusted_at</Mono>; when it was done is{' '}
        <Mono>created_at</Mono>): on hand starts from the last approved count, so a reversal dated after a count would
        be added on top of what the count found, which already held the mistake.
      </P>
      <P>
        Permissions: View reads, Use counts (start, lines, areas, submit, cancel a draft), Manage approves, reopens,
        cancels a submitted count, adjusts and sets up; checked with <Mono>requirePermission()</Mono> and{' '}
        <Mono>permissionAtLeast()</Mono> (<Mono>stockAccess()</Mono>). Values (stock value, a move&apos;s or a
        difference&apos;s value) only with Costing view; a delivery&apos;s <Mono>cost_per_base</Mono> and value (its
        supplier&apos;s price and line total) also need purchasing prices (<Mono>sees_prices</Mono>:{' '}
        <Mono>seesPurchasingPrices()</Mono> on <Mono>purchasing_setup</Mono>, as recipes&apos; explanation does).
        Who did it (every <Mono>_by</Mono> column, the second person rule) is <Mono>stockPerson(req)</Mono>: on a
        shared device the office PIN person switched in (<Mono>req.acting</Mono>), by their own sign-in email, else
        the account; <Mono>approvalProblem()</Mono> compares every form of the approver&apos;s name (email and sub).
        Every id is the group&apos;s: venues by{' '}
        <Mono>requireOwnVenue()</Mono>, items, areas (also the count&apos;s venue&apos;s), key lists, counts and
        adjustments filtered by <Mono>tenant_id</Mono>.
      </P>
      <H3>Counting</H3>
      <P>
        <Mono>countScope()</Mono>: a full count covers the active items in the venue&apos;s areas and every active item
        with a move there; a key count its list&apos;s items. <Mono>countUnits(item, packs)</Mono> gives the units a
        line takes (standard units of the item&apos;s kind, its own <Mono>inv_item_units</Mono>, its supplier
        packs as <Mono>pack:&lt;quote id&gt;</Mono>); <Mono>entriesToBase()</Mono> totals a line with sizes from that
        list only (a pack is also named by its name, &quot;case&quot;). The review is <Mono>countReview()</Mono>:
        expected = <Mono>stockOnHand()</Mono> at <Mono>counted_at</Mono> without the count itself, the difference and
        its value at <Mono>itemCostsAt()</Mono> then; <Mono>expected</Mono> gives every sheet item&apos;s figure (null for one
        never counted), shown beside each line while counting. Blind counting (<Mono>blind_count</Mono>) leaves{' '}
        <Mono>review</Mono> and <Mono>expected</Mono> out while the count is a draft, for everyone, and Pepper&apos;s{' '}
        <Mono>count_stock</Mono> card leaves out each line&apos;s &quot;was&quot; figure (<Mono>countPlan()</Mono>{' '}
        reads <Mono>blind_count</Mono> from <Mono>/meta</Mono>); on hand itself (the On hand tab,{' '}
        <Mono>stock_on_hand</Mono>, the ledger) stays readable with Stock View. <Mono>later_count</Mono> names an
        approved count at the venue dated after a draft or submitted one: the items it counted keep its figures.
      </P>
      <InfoBox>
        The count sheet saves each line as it is typed (debounced, about a second) instead of a Save button: the one
        place Standard Design Rule 5 gives way, so two people can count two areas at once and a sleeping phone loses
        nothing. The sheet fetches the count every few seconds while it is a draft. <Mono>useLineSaver()</Mono>{' '}
        (<Mono>components/stock/lineSaver.js</Mono>, over <Mono>lineSaves()</Mono> in <Mono>shared/stock.js</Mono>, which
        sends one line&apos;s saves one after the other and remembers one that failed) cancels a fetch of the count that was asked for before a line was saved; shows the
        server&apos;s line again once it holds what was typed; and keeps every line that isn&apos;t the server&apos;s yet in
        one store for each count (<Mono>countLines()</Mono>, <Mono>components/stock/countLines.js</Mono>, no React in it), for the
        life of the app, so a save still on its way when the sheet closes is known when it opens again. They are sent
        again on <Mono>online</Mono>, Try again and before a submit. Sending the count in awaits{' '}
        <Mono>flush()</Mono>, true only when no line is waiting, saving or failed; a line the server refused itself
        (<Mono>refusesLine()</Mono>: a 4xx that isn&apos;t the count&apos;s own 409) is named and can be left out. The sheet is read only when the count&apos;s <Mono>can_count</Mono> is false.
      </InfoBox>
      <H3>Waste (phase 4b, migration 308)</H3>
      <P>
        Tables: <Mono>waste_reasons</Mono> (the group&apos;s: <Mono>name</Mono> unique ignoring case,{' '}
        <Mono>kind</Mono> spoilage | preparation | plate, <Mono>sort_order</Mono>, <Mono>is_active</Mono>; seeded
        once per group from <Mono>WASTE_REASON_SEEDS</Mono> by the migration for groups that exist and by{' '}
        <Mono>ensureWasteReasons()</Mono> on a new group&apos;s first read, the flag{' '}
        <Mono>stock_settings.waste_reasons_seeded</Mono> keeping deleted reasons gone), <Mono>stock_waste</Mono>{' '}
        (venue, <Mono>wasted_at</Mono>, <Mono>day</Mono> the venue&apos;s trading day, <Mono>what</Mono> item |
        recipe | dish with <Mono>item_id</Mono>, <Mono>recipe_id</Mono> (a prep batch) or <Mono>dish_id</Mono> (a
        plain id, no foreign key: the menu save re-inserts dishes) and the matrix scope{' '}
        <Mono>revenue_stream_id</Mono> / <Mono>order_type_id</Mono>; <Mono>name</Mono>, <Mono>qty</Mono>,{' '}
        <Mono>unit</Mono> and <Mono>qty_base</Mono> as logged; <Mono>reason_id</Mono> with the reason&apos;s{' '}
        <Mono>reason</Mono> and <Mono>reason_kind</Mono> then; <Mono>value</Mono> pounds; <Mono>gaps</Mono> jsonb
        text; note, <Mono>photo_url</Mono>, <Mono>wasted_by</Mono>; <Mono>undone_at</Mono>/<Mono>_by</Mono>;{' '}
        <Mono>reverses_id</Mono> unique) and <Mono>stock_waste_items</Mono> (each item it took off:{' '}
        <Mono>qty_base</Mono> as bought, below zero on a reversing entry, and <Mono>cost_per_base</Mono> then).
      </P>
      <P>
        Breaking in: <Mono>itemsOf(what, ctx)</Mono> in <Mono>shared/stockItems.js</Mono> (its own file:{' '}
        <Mono>shared/stock.js</Mono> can&apos;t import the cost engine, which imports procurement, which re-exports
        stock) takes an item as it is, a prep batch through <Mono>recipeMakes()</Mono> (yield less loss) and its
        lines, and a dish through <Mono>dishCost()</Mono>&apos;s lines: the recipe <Mono>recipeFor()</Mono> picks for
        the venue, stream and order type, the options&apos; rules and a deal&apos;s picks (<Mono>flatPicks()</Mono>),
        each line bought at its yield (<Mono>dishCost()</Mono>&apos;s lines carry <Mono>yield_pct</Mono> since 4b).
        What it can&apos;t say is a gap in words, never a refusal: no recipe, a unit with no size, a draft with a{' '}
        <Mono>source</Mono> (<Mono>needsCheck()</Mono>: <em>not checked yet</em>), a meal deal with no picks. A
        service takes nothing. The ctx is <Mono>wasteCtx()</Mono> (<Mono>coverageCtx()</Mono>&apos;s: every menu,
        draft over live). Each item is valued with <Mono>itemCostsAt()</Mono> at the moment it is logged.
      </P>
      <P>
        Till voids: <Mono>loadWastedVoids()</Mono> reads <Mono>pos_check_lines</Mono> with{' '}
        <Mono>status = &apos;voided&apos;</Mono> and <Mono>void_waste</Mono>, <Mono>NOT pos_checks.is_generated</Mono>{' '}
        (D10), the line&apos;s own record from <Mono>pos_checks.state</Mono> (its modifiers and combo picks), the
        trading day from <Mono>void_day_id</Mono> (else the venue&apos;s at the void&apos;s moment, by the till&apos;s day
        start), who from <Mono>cash_staff</Mono>; <Mono>voidReason()</Mono> names the group&apos;s reason of the
        void&apos;s words, else preparation. Never copied into <Mono>stock_waste</Mono>, never undone here.
      </P>
      <P>
        What a void took off is kept (migration 310): <Mono>stock_void_waste</Mono> (keyed by the till line&apos;s id,
        no foreign key to <Mono>pos_check_lines</Mono>, which the till rewrites on every save; the check&apos;s{' '}
        <Mono>at</Mono> and <Mono>qty</Mono> it was broken in for, the recipe, the gaps) and{' '}
        <Mono>stock_void_waste_items</Mono> (each item&apos;s <Mono>qty_base</Mono> and <Mono>cost_per_base</Mono> at
        the void&apos;s moment). <Mono>loadWastedVoids()</Mono> breaks a void in only when nothing is kept for it, its
        own record changed, or its till day is still open (D9: open days are recomputed, closed ones never change);
        a dish on no menu now keeps what was kept, and isn&apos;t kept when nothing was. Keeping happens under the
        group&apos;s advisory lock in a savepoint, only in a read committed transaction that can write (a report
        run&apos;s repeatable read breaks in without keeping). The sweep <Mono>jobs/stock-voids.js</Mono> (every 10
        minutes, <Mono>sweepVoidWaste()</Mono>, system mode per group) keeps the last 14 days&apos; voids nobody has
        read yet. Both are <Mono>waste</Mono> moves (<Mono>wasteMoves</Mono>, <Mono>voidWasteMoves</Mono> in{' '}
        <Mono>MOVE_SOURCES</Mono>); an undone entry moves nothing; a reversing entry is dated at its original&apos;s{' '}
        <Mono>wasted_at</Mono> and <Mono>day</Mono> (a count between keeps its figure). The trading day is{' '}
        <Mono>venueDay()</Mono>: <Mono>businessDate()</Mono> at the till&apos;s <Mono>day_starts_at</Mono>, else 04:00,
        by <Mono>venueTradingDay(venue, at)</Mono> (<Mono>services/stockSvc.js</Mono>, over a venue row read with{' '}
        <Mono>pos_settings.day_starts_at</Mono>), the one rule for the venue&apos;s day now that{' '}
        <Mono>venueToday()</Mono> and the food cost week use too.
      </P>
      <P>
        Routes (<Mono>api/src/routes/stockWaste.js</Mono>): <Mono>GET/POST /waste-reasons</Mono>,{' '}
        <Mono>PUT /waste-reasons/order</Mono> (every reason), <Mono>PUT /waste-reasons/:reasonId</Mono> (whole),{' '}
        <Mono>DELETE /waste-reasons/:reasonId</Mono> (409 <Mono>reason_in_use</Mono>; Manage for changes);{' '}
        <Mono>GET /venues/:venueId/waste/pickers</Mono> (items with their units, prep recipes with theirs, dishes,
        streams, order types, active reasons, <Mono>today</Mono>); <Mono>POST /venues/:venueId/waste/preview</Mono>{' '}
        and <Mono>POST /venues/:venueId/waste</Mono> (<Mono>WasteBody</Mono>, Use); <Mono>GET /venues/:venueId/waste?day=|from=&to=</Mono>{' '}
        (entries and voids, <Mono>by_kind</Mono>, <Mono>can_undo</Mono> / <Mono>can_reverse</Mono> per entry by{' '}
        <Mono>wasteUndo()</Mono>, <Mono>venue_problem</Mono> on a shared device at another venue);{' '}
        <Mono>GET /venues/:venueId/waste/summary?from=&to=&days=&by=</Mono> (<Mono>wasteTotals()</Mono>: a reversing
        entry counts minus one; <Mono>days</Mono> trading days up to <Mono>to</Mono>, the venue&apos;s today by
        default);{' '}
        <Mono>POST /waste/:wasteId/undo</Mono> (its trading day: whoever logged it with Use, or Manage; 409{' '}
        <Mono>day_over</Mono> after), <Mono>POST /waste/:wasteId/reverse</Mono> (Manage, after its day),{' '}
        <Mono>POST /waste/:wasteId/photo</Mono> (multipart, storage folder <Mono>waste</Mono>; the file&apos;s first
        bytes must be a JPEG, PNG, WebP or HEIC and it is stored under that type&apos;s extension, never the
        filename&apos;s: <Mono>/uploads/</Mono> is served on the admin&apos;s origin). Logging, undo, reverse and the
        photo hold a shared device&apos;s person to its venue (<Mono>venueProblem()</Mono>, 403{' '}
        <Mono>venue</Mono>). An entry&apos;s <Mono>unvalued</Mono> counts its items with no price paid (the value is
        then partial). Values need Costing view everywhere.
      </P>
      <H3>Transfers (phase 4b, migration 309)</H3>
      <P>
        Tables: <Mono>stock_transfers</Mono> (<Mono>number</Mono> per group under an advisory lock,{' '}
        <Mono>from_venue_id</Mono> &lt;&gt; <Mono>to_venue_id</Mono>, <Mono>status</Mono> sent | received | cancelled,
        note, sent, received (with <Mono>receive_note</Mono>) and cancelled by and at) and{' '}
        <Mono>stock_transfer_lines</Mono> (one per item: <Mono>qty</Mono>/<Mono>unit</Mono>/<Mono>qty_base</Mono>{' '}
        sent, <Mono>received_qty</Mono>/<Mono>received_unit</Mono>/<Mono>received_base</Mono> once received,{' '}
        <Mono>cost_per_base</Mono> the sender&apos;s average when sent). <Mono>transferLineMoves()</Mono> in{' '}
        <Mono>shared/stock.js</Mono> gives a line&apos;s moves: <Mono>transfer_out</Mono> at the sender when sent;
        once received, <Mono>transfer_out</Mono> of what arrived and <Mono>lost_in_transit</Mono> of the rest (
        <Mono>lostInTransit()</Mono>, never below zero), both at <Mono>sent_at</Mono>, and <Mono>transfer_in</Mono>{' '}
        at the receiver at <Mono>received_at</Mono>; once cancelled, <Mono>transfer_in</Mono> back at the sender at{' '}
        <Mono>cancelled_at</Mono>. One source (<Mono>transferMoves</Mono>) in <Mono>MOVE_SOURCES</Mono>; its moves
        carry <Mono>cost_fixed</Mono>, so a line the sender had no cost for has no value at either end (never the
        receiver&apos;s own average). A line received as sent is typed in by <Mono>asSentEntry()</Mono> (the unit it
        was sent in while that unit&apos;s size is the same, else the base quantity sent), on the page and in
        Pepper&apos;s <Mono>receive_transfer</Mono>.
      </P>
      <P>
        Routes (<Mono>api/src/routes/stockTransfers.js</Mono>): <Mono>GET /venues/:venueId/transfers</Mono>{' '}
        (<Mono>incoming</Mono>, <Mono>outgoing</Mono>, <Mono>history</Mono>, <Mono>can_send</Mono>),{' '}
        <Mono>GET /transfers/:transferId</Mono> (lines with each item&apos;s count units),{' '}
        <Mono>POST /venues/:venueId/transfers</Mono> (<Mono>TransferBody</Mono>: <Mono>to_venue_id</Mono> and{' '}
        <Mono>lines</Mono>, or one <Mono>item_id</Mono>/<Mono>qty</Mono>/<Mono>unit</Mono> for the plain form),{' '}
        <Mono>POST /transfers/:transferId/receive</Mono> (<Mono>ReceiveBody</Mono>: every line once, 0 when none
        came), <Mono>POST /transfers/:transferId/cancel</Mono> (a sent one). All Stock use; a shared device acts only
        at its own venue (<Mono>venueProblem()</Mono> in <Mono>routes/stock.js</Mono>: the app has no list of venues
        per person, the device&apos;s venue is the one limit there is). Both venues are the group&apos;s:{' '}
        <Mono>requireOwnVenue()</Mono>, <Mono>refuseOtherTenantsVenues</Mono> and the route&apos;s own lookup of{' '}
        <Mono>to_venue_id</Mono>.
      </P>
      <InfoBox>
        A transfer in is valued at the sender&apos;s cost on its line, but it doesn&apos;t join the receiver&apos;s
        average paid (<Mono>costAt()</Mono> reads deliveries): later moves of that item at the receiver are valued at
        its own deliveries&apos; average. Full counts cover items received by transfer (<Mono>countScope()</Mono>).
      </InfoBox>
      <H3>Admin</H3>
      <P>
        <Mono>pages/Stock.jsx</Mono> (lazy; <Mono>?venue= &amp;tab= &amp;count= &amp;item= &amp;transfer= &amp;date= &amp;waste=
        &amp;period=</Mono>; <Mono>inRole(&apos;stock&apos;)</Mono>) with lazy tabs in <Mono>components/stock/</Mono>. The
        open tab puts its sentence and its tools in the page&apos;s header with <Mono>StockHead</Mono>{' '}
        (<Mono>shared.jsx</Mono>, a portal; nothing on the phone); the words are <Mono>stockWords.js</Mono> (pure, read
        by <Mono>api/test/stock-page-words.test.mjs</Mono>): each tab&apos;s sentence, <Mono>stockToDo()</Mono> (To do
        first), <Mono>countProgress()</Mono>, <Mono>nextArea()</Mono>, <Mono>reviewParts()</Mono>. Tabs:{' '}
        <Mono>Waste.jsx</Mono> (<Mono>WasteList</Mono>, the week&apos;s summary), <Mono>WasteForm.jsx</Mono>{' '}
        (<Mono>useWastePickers</Mono>; what was wasted this week to tap; the preview as a query without the note; the
        photo by <Mono>photoCapture()</Mono> after the save), <Mono>Transfers.jsx</Mono> (windows to send, change and
        receive; receive only on the receiving venue&apos;s page, cancel on the sender&apos;s),{' '}
        <Mono>OnHand.jsx</Mono>, <Mono>ItemHistory.jsx</Mono>, <Mono>Counts.jsx</Mono> (<Mono>StartCount</Mono>,{' '}
        <Mono>CountRow</Mono>), <Mono>CountSheet.jsx</Mono>, <Mono>CountReview.jsx</Mono>, <Mono>Usage.jsx</Mono>,{' '}
        <Mono>Variance.jsx</Mono>, <Mono>Adjustments.jsx</Mono> and <Mono>StockSettings.jsx</Mono> (six parts, one at a
        time: <Mono>Areas</Mono>, <Mono>KeyLists</Mono>, <Mono>CountDays</Mono>, <Mono>CountingRules</Mono>,{' '}
        <Mono>WasteReasons</Mono>, and <Mono>VarianceBand</Mono>, <Mono>Pars</Mono> and <Mono>Buffer</Mono> together).
        A settings part keeps only what was changed over the saved copy (<Mono>useEdits()</Mono>).{' '}
        <Mono>PUT /venues/:id/settings</Mono> is whole (<Mono>rota</Mono> and <Mono>par_mode</Mono>): Count days and
        Pars each send the other as it is saved. <Mono>shared.jsx</Mono> also has the queries (<Mono>useStockMeta</Mono>,{' '}
        <Mono>useStockList</Mono>, <Mono>useCounts</Mono>, <Mono>useTransfers</Mono>, <Mono>useWasteDay</Mono>),{' '}
        <Mono>EntriesEditor</Mono>, <Mono>QtyUnit</Mono>, <Mono>ItemFinder</Mono> and <Mono>HowItWorks</Mono>. Phone:{' '}
        <Mono>pages/mobile/MobileStockCount.jsx</Mono>{' '}
        and the Stock count tile (<Mono>mobile/registry.js</Mono>, areas <Mono>stock</Mono>);{' '}
        <Mono>pages/mobile/MobileStockWaste.jsx</Mono> and its Waste tile (phase 4b). The Items and prices page&apos;s{' '}
        <Mono>?tab=stock</Mono> links to <Mono>/stock</Mono>. Test ids: <Mono>stock-row</Mono>,{' '}
        <Mono>stock-count-line</Mono>, <Mono>stock-entry-qty</Mono>, <Mono>stock-count-submit</Mono>,{' '}
        <Mono>stock-count-zero-all</Mono>, <Mono>stock-count-unsaved</Mono>, <Mono>stock-count-refused</Mono>, <Mono>stock-count-approve</Mono>, <Mono>stock-review-row</Mono>,{' '}
        <Mono>stock-adjust-save</Mono>, <Mono>stock-area-add</Mono>; 4b <Mono>waste-form</Mono>,{' '}
        <Mono>waste-search</Mono>, <Mono>waste-pick</Mono>, <Mono>waste-qty</Mono>, <Mono>waste-unit</Mono>,{' '}
        <Mono>waste-reason</Mono> (<Mono>data-reason</Mono>), <Mono>waste-preview</Mono>, <Mono>waste-save</Mono>,{' '}
        <Mono>waste-row</Mono> (<Mono>data-kind</Mono> logged | till_void), <Mono>waste-undo</Mono>,{' '}
        <Mono>waste-confirm</Mono>, <Mono>transfer-row</Mono> (<Mono>data-status</Mono>), <Mono>transfer-open-receive</Mono>,{' '}
        <Mono>transfer-receive-qty</Mono>, <Mono>transfer-send-save</Mono>, <Mono>transfer-cancel</Mono>,{' '}
        <Mono>waste-reason-row</Mono>; <Mono>stock-says</Mono> (the sentence), <Mono>stock-to-do-row</Mono>,{' '}
        <Mono>stock-count-autosave</Mono> (<Mono>data-tone</Mono>), <Mono>stock-line-state</Mono> (<Mono>data-state</Mono>),{' '}
        <Mono>stock-count-retry</Mono>, <Mono>transfer-new</Mono>, <Mono>stock-adjust-new</Mono>,{' '}
        <Mono>stock-settings-parts</Mono>, <Mono>stock-par-mode-save</Mono>.
      </P>
      <H3>Today, Pepper, reports</H3>
      <P>
        Today: source <Mono>stock</Mono> in <Mono>services/opsToday.js</Mono> (module <Mono>stock</Mono>):{' '}
        <Mono>stock_count_due</Mono> on the venue&apos;s count day until a count of the kind it counts, dated that
        day, is submitted (a full count, or one of its <Mono>key_list_id</Mono>; a quick count, a key count with no
        list, never is) (Use) and <Mono>stock_count_to_approve</Mono> for whoever may approve{' '}
        (<Mono>approvalProblem()</Mono>). Their action is <Mono>/stock?tab=counts&amp;venue=&amp;count=</Mono>, which
        the phone maps to <Mono>/mobile/stock-count</Mono> (<Mono>PHONE_PAGES</Mono> in{' '}
        <Mono>admin/src/mobile/today.js</Mono>; the page reads <Mono>?venue=</Mono> and <Mono>?count=</Mono>). Pepper{' '}
        (<Mono>ai/tools/stock.js</Mono>): <Mono>stock_on_hand</Mono>, <Mono>stock_moves</Mono> (read) and{' '}
        <Mono>count_stock</Mono> (consequential, <Mono>needs: &apos;use&apos;</Mono>; entries in several units, an
        area; the quick count route; since 23 Dec 2026 its card is refused in the staff chat unless every quantity is a number the person said that message, <Mono>unsaidCounts()</Mono> with Pepper&apos;s <Mono>saidNumbers()</Mono>). Wave 10 (25 Dec 2026, <Mono>ai/tools/stockManage.js</Mono>, Stock manage):{' '}
        <Mono>stock_counts</Mono> (read, View), <Mono>approve_count</Mono>, <Mono>adjust_stock</Mono> (reversible; Undo is <Mono>POST /adjustments/:id/reverse</Mono>),{' '}
        <Mono>change_storage_areas</Mono>, <Mono>close_stock_period</Mono>. Each card pins a stamp of its plan (<Mono>seen</Mono>, <Mono>sameAsCard()</Mono> in{' '}
        <Mono>ai/tools/util.js</Mono>, <Mono>services/stamp.js</Mono>) and Confirm refuses another; <Mono>GET /counts/:id</Mono> (sent in) and{' '}
        <Mono>GET /venues/:id/variance</Mono> (an open stored period) answer a <Mono>stamp</Mono>, which <Mono>POST /counts/:id/approve</Mono> and{' '}
        <Mono>POST /periods/:id/close</Mono> take as an optional <Mono>stamp</Mono> and check under their lock (409 <Mono>changed_meanwhile</Mono>). Test{' '}
        <Mono>api/test/pepper-inventory.test.mjs</Mono>. The plain form <Mono>stock_key_count</Mono> (<Mono>api/src/forms/stock.js</Mono>);
        registry <Mono>shared/registry/stock.js</Mono>. Reports (<Mono>reports/catalogue/stock.js</Mono>, works in{' '}
        <Mono>reports/work/stock.js</Mono>): <Mono>stock.on_hand</Mono> (was <Mono>purchasing.stock</Mono>),{' '}
        <Mono>stock.moves</Mono>, <Mono>stock.counts</Mono>, <Mono>stock.count_lines</Mono> (expected, counted,
        difference, value, <Mono>latest</Mono>), <Mono>stock.adjustments</Mono>; values need Costing, and a
        delivery&apos;s on <Mono>stock.moves</Mono> is its own field <Mono>paid</Mono> (measure Value received),
        which needs <Mono>purchasing_setup</Mono> as the purchasing subjects&apos; money does; counts and count lines
        open at their venue (<Mono>?venue=</Mono>); the starter{' '}
        <Mono>stock_last_count_differences</Mono>. Phase 4b: Today&apos;s <Mono>stock_transfer_to_receive</Mono>{' '}
        (each transfer sent to the venue, for Stock use; action <Mono>/stock?tab=transfers&amp;venue=&amp;transfer=</Mono>,
        which the phone opens on the office: <Mono>PHONE_TABS</Mono>); Pepper&apos;s <Mono>log_waste</Mono>{' '}
        (reversible: its inverse is <Mono>POST /waste/:id/undo</Mono>), <Mono>waste_summary</Mono> (read),{' '}
        <Mono>send_transfer</Mono> and <Mono>receive_transfer</Mono> (consequential), all <Mono>needs: &apos;use&apos;</Mono>,
        Activity words in <Mono>shared/pepperActions.js</Mono>; the plain forms <Mono>stock_waste</Mono> (with a photo
        attached after the save) and <Mono>stock_transfer</Mono> (one item); registry objects <Mono>stock.waste</Mono>,{' '}
        <Mono>stock.waste_reasons</Mono>, <Mono>stock.transfers</Mono> (opened at their tabs: the page&apos;s nav
        record in <Mono>shared/nav/stock.js</Mono> lists <Mono>waste</Mono> and <Mono>transfers</Mono> among its{' '}
        <Mono>tabs</Mono>); report subjects <Mono>stock.waste</Mono> (a row per item of each entry, voids included;
        a row opens <Mono>/stock?tab=waste&amp;venue=&amp;date=&amp;waste=</Mono>, the Waste tab on its trading day
        with the entry picked out) and <Mono>stock.transfers</Mono> (a row per line at each end),
        starters <Mono>stock_waste_by_reason_week</Mono> and <Mono>stock_transfers_in_transit</Mono>. Tests:{' '}
        <Mono>api/test/stock-counts.test.mjs</Mono>, <Mono>api/test/stock-on-hand.test.mjs</Mono>,{' '}
        <Mono>api/test/stock-waste.test.mjs</Mono>, <Mono>api/test/stock-transfers.test.mjs</Mono>,{' '}
        <Mono>shared/test/stock.test.mjs</Mono>, <Mono>shared/test/stockWaste.test.mjs</Mono>; fixtures{' '}
        <Mono>api/test/support/fixtures/stock.mjs</Mono> (kinds <Mono>areaId</Mono>, <Mono>reasonId</Mono>,{' '}
        <Mono>wasteId</Mono>, <Mono>transferId</Mono>).
      </P>
      <H3>Usage from sales (phase 5)</H3>
      <P>
        Migration 311 (<Mono>docs/INVENTORY.md</Mono> 7 and 9, decisions D9 and D10). The walk is the cost
        engine&apos;s: <Mono>usageOf(sold, scope, ctx)</Mono> in <Mono>shared/costing.js</Mono> turns one sold dish
        (options by id or, for an online order, by their words through <Mono>matchOptions()</Mono>; a meal deal&apos;s
        picks, or with none its <Mono>typicalPicks()</Mono> from <Mono>ctx.pickMix</Mono>) into{' '}
        <Mono>{'{ items: [{ item_id, qty_base }], uncosted: [{ reason, text, fix }] }'}</Mono> on{' '}
        <Mono>dishCost()</Mono>&apos;s lines (each carries <Mono>bought</Mono>: recipeCost()&apos;s{' '}
        <Mono>bought_qty</Mono>, as bought after its yield) and, for a prep recipe inside, on <Mono>recipeCost()</Mono>&apos;s
        own lines by its yield and loss. So <Mono>cost = sum(qty_base x per_base)</Mono> by construction.{' '}
        <Mono>itemsOf()</Mono> (waste) is built on it (<Mono>recipeUsage()</Mono> for a batch).
      </P>
      <P>
        Sold lines are read once: <Mono>loadSoldLines()</Mono> beside <Mono>loadSold()</Mono> in{' '}
        <Mono>services/recipeCoverageSvc.js</Mono> on the channel fragments <Mono>SOLD_FROM</Mono> (till and kiosk:
        closed checks, lines not voided, test sales left out, on <Mono>pos_days.business_date</Mono>, options and
        combo from <Mono>pos_checks.state</Mono>; online: the counted statuses on <Mono>service_date</Mono>, the order
        type the order&apos;s, else Online ordering setup&apos;s for its fulfilment, else the type of that name; imported:{' '}
        <Mono>ext_line_parts</Mono> main, options and extra dishes, VAT out by the line&apos;s tax share, refunds only
        with <Mono>stock_settings.refunds_return_stock</Mono>; GloriaFood by <Mono>gloriaDayRows()</Mono> on
        the link&apos;s day basis and its own mapping, below; and what the kitchen made again, channel{' '}
        <Mono>remake</Mono>). <Mono>loadPickMix()</Mono> reads the last 30 days&apos; picks of the deals that
        need them.
      </P>
      <P>
        <Mono>services/stockUsageSvc.js</Mono>: <Mono>computeDays()</Mono> replaces the days&apos; rows in one
        transaction: <Mono>stock_usage_days</Mono> (tenant, venue, day, item; <Mono>qty_base</Mono>,{' '}
        <Mono>cost_per_base</Mono> and <Mono>cost_how</Mono> average | last | standard at the day&apos;s last sale,{' '}
        <Mono>channels</Mono> jsonb, <Mono>at</Mono> the day&apos;s last sale) and <Mono>dish_cost_days</Mono> (venue,
        day, channel, dish and section by id and name, stream, order type, recipe, <Mono>qty</Mono>,{' '}
        <Mono>sales_pence</Mono>, <Mono>net_pence</Mono> VAT out, <Mono>cost</Mono> pounds, <Mono>uncosted_qty</Mono>,{' '}
        <Mono>typical_qty</Mono>, <Mono>left_out</Mono>, <Mono>gaps</Mono>), and <Mono>stock_usage_marks</Mono> (each
        day&apos;s fingerprint from <Mono>dayFingerprints()</Mono>: per channel lines, quantity, last change, and the
        imported parts&apos; hash). <Mono>runVenueUsage()</Mono> works out the venue&apos;s last{' '}
        <Mono>USAGE_DAYS</Mono> (14) trading days (<Mono>venueToday()</Mono>: the till&apos;s day start, else 04:00)
        that changed, were marked (<Mono>stock_usage_venues.dirty_from</Mono>, set by <Mono>markUsageDirty()</Mono>:
        the recipe, link and option rule plugins call <Mono>marksUsageOnChange(app)</Mono>, an <Mono>onSend</Mono>{' '}
        hook; the refunds setting) or were never worked out; <Mono>usageHooks.isDayClosed(venueId, day, ranges)</Mono>{' '}
        keeps closed days (phase 6a: from the venue&apos;s closed periods, below). <Mono>sweepStockUsage()</Mono> (job <Mono>jobs/stock-usage.js</Mono>, every 5
        minutes) registers the venues of groups with recipes, claims due ones with a lease
        (<Mono>running_until</Mono>, <Mono>FOR UPDATE SKIP LOCKED</Mono>), runs each in system mode and lets go
        (<Mono>releaseVenue()</Mono> sets <Mono>last_run_at</Mono>; a Recompute lets go of its lease only, with{' '}
        <Mono>ran: false</Mono>). <Mono>salesTakenOff()</Mono>&apos;s <Mono>up_to</Mono> is the later of the last day
        worked out and the job&apos;s last run without an error, so a run that found nothing changed still moves it.
      </P>
      <P>
        A dish sold that is on no menu now (taken off since, or its menu deleted) is costed by{' '}
        <Mono>goneDishes()</Mono>: the newest live release holding it (<Mono>menu_releases.snapshot</Mono>, through{' '}
        <Mono>dishMap()</Mono>), else a stand-in when the sale says enough (a meal deal sold with its picks, or a dish
        whose <Mono>recipe_links</Mono> row is still kept). It is <Mono>left_out = 'gone'</Mono> only when no recipe is
        known for it. <Mono>dish_cost_days.cost</Mono> is the cost of the items that had a price, and null (never 0)
        when none had one.
      </P>
      <P>
        Routes (<Mono>routes/stockUsage.js</Mono>): <Mono>GET /api/stock/venues/:venueId/usage?from=&amp;to=&amp;days=</Mono>{' '}
        (Stock view; values with Costing view; at most 31 days; <Mono>to</Mono> left out is the venue&apos;s trading
        day today and <Mono>from</Mono> the <Mono>days</Mono> before it, 7 by default, which Pepper&apos;s{' '}
        <Mono>usage_summary</Mono> passes rather than calendar dates) and <Mono>POST .../usage/recompute</Mono>{' '}
        <Mono>{'{ from, to }'}</Mono> (Stock manage; up to 31 days, none after today; 409 while the job holds the
        venue). On hand, the ledger and count scopes read the usage moves; <Mono>/settings</Mono> takes{' '}
        <Mono>refunds_return_stock</Mono> and the venue&apos;s settings <Mono>par_mode</Mono> (whole saves). The order
        form (purchasing&apos;s <Mono>orderStock()</Mono>) shows on hand, on order and usage over 7 days with Stock view,
        and fills pars by <Mono>packsToPar(par, quote, parStock(mode, stock))</Mono> with <Mono>parModeOf()</Mono>.
        Without Stock view its <Mono>par_mode</Mono> is <Mono>order</Mono> (<Mono>par_mode_venue</Mono> the
        venue&apos;s, <Mono>sees_stock</Mono> false), so <Mono>par_packs</Mono>, Fill to par, the Par button and
        Pepper&apos;s <Mono>fill_to_par</Mono> fill the one figure and none tells what is on hand.
        Menu margins&apos; <Mono>GET /api/menu-margins/sold</Mono> sums <Mono>dish_cost_days</Mono> by{' '}
        <Mono>soldMargins()</Mono>; without till reports view it leaves out <Mono>SALES_FIELDS</Mono> (sales, net,
        GP, cost %, GP %, band) and says <Mono>sees_sales: false</Mono>. Pepper: <Mono>usage_summary</Mono> (read). Reports: <Mono>stock.usage</Mono>,{' '}
        <Mono>stock.dish_sales</Mono> (module costing; sales need till reports), starters{' '}
        <Mono>stock_theoretical_food_cost_week</Mono> and <Mono>uncosted_dishes_by_sales</Mono> (now on{' '}
        <Mono>dish_cost_days</Mono>); <Mono>stock_usage_marks</Mono> and <Mono>stock_usage_venues</Mono> are decided
        out. Tests: <Mono>shared/test/stockUsage.test.mjs</Mono>, <Mono>api/test/stock-usage.test.mjs</Mono>; the
        fixtures recompute late (<Mono>fillLate</Mono>, after the till&apos;s sales).
      </P>

      <H3>Remakes and GloriaFood in usage (migration 413)</H3>
      <P>
        <strong>Remakes.</strong> <Mono>kds_log</Mono> has <Mono>line_id</Mono>, <Mono>dish_id</Mono> and <Mono>qty</Mono> on a
        remake. The kitchen screen&apos;s event names the ticket and its line only; the cloud&apos;s sequencer reads the dish and
        the quantity from the ticket (<Mono>shared/pos/kitchen.js</Mono>), so an older hub or till bundle sends all it needs
        to. <Mono>loadRemakes()</Mono> in <Mono>services/recipeCoverageSvc.js</Mono> gives each back with its line&apos;s options and
        picks as a sold line for no money on channel <Mono>remake</Mono>. A row with no <Mono>line_id</Mono> (from before) is left
        out. In <Mono>dish_cost_days</Mono> a remake&apos;s cost counts in the week&apos;s food cost; every reader of what sold leaves the
        channel out (<Mono>channel &lt;&gt; &apos;remake&apos;</Mono>).
      </P>
      <P>
        <strong>GloriaFood.</strong> <Mono>gloriafood_map_rules</Mono> (venue or null, <Mono>what</Mono> dish | option,{' '}
        <Mono>ref</Mono> the name in lower case, <Mono>action</Mono> map | ignore | keep, targets as plain ids).{' '}
        <Mono>shared/gloriafoodMapping.js</Mono> hands an order to the item mapping&apos;s <Mono>mapCheck()</Mono> with the names
        as refs; <Mono>services/gloriafoodMappingSvc.js</Mono> loads the rules and <Mono>gfPence()</Mono> shares the
        order&apos;s discounts and tax over its dishes. Routes under <Mono>/api/gloriafood/mapping</Mono>: <Mono>GET /</Mono>,{' '}
        <Mono>GET /venues</Mono>, <Mono>PUT /rules</Mono>, <Mono>DELETE /rules/:gloriaRuleId</Mono>,{' '}
        <Mono>PUT /venues/:venueId/till</Mono> (Cash-up view reads, manage changes).{' '}
        <Mono>gloriafood_venue_links.rung_up_on_till</Mono>: true, the orders are kept with the day&apos;s lines (<Mono>uncounted</Mono>) and
        counted nowhere; null with another till connected, listed as <Mono>gloriafood_till</Mono> and nothing taken off
        (<Mono>gfTakes()</Mono>). On a closed day a GloriaFood line or a remake is known by its place in its order (<Mono>src</Mono>), so a rule made
        since never makes late sales; an order cancelled since does.
      </P>
      <H3>Stock periods and variance (phase 6a)</H3>
      <P>
        Migration 312 (<Mono>docs/INVENTORY.md</Mono> 8.1, decision D9): <Mono>stock_periods</Mono> (tenant, venue,{' '}
        <Mono>opening_count_id</Mono>, <Mono>closing_count_id</Mono>, <Mono>from_at</Mono> / <Mono>to_at</Mono> the two
        counts&apos; moments, <Mono>status</Mono> open | closed, <Mono>days_from</Mono> / <Mono>days_to</Mono> the trading
        days it holds once closed, <Mono>figures</Mono> jsonb frozen at closing, who and when closed and reopened,{' '}
        <Mono>reopen_note</Mono>, <Mono>history</Mono>), <Mono>stock_variance_reviews</Mono> (period, item, who, when,
        note), <Mono>stock_usage_late</Mono> and <Mono>stock_usage_late_items</Mono> (late sales on a closed day),{' '}
        <Mono>stock_settings.variance_band_pct</Mono> / <Mono>variance_item_pct</Mono> / <Mono>variance_item_pounds</Mono>{' '}
        (1, 3, 50) and <Mono>dish_cost_days.item_type</Mono>. All RLS forced. The migration also made periods between
        the approved full counts already taken.
      </P>
      <P>
        The rule is <Mono>shared/variance.js</Mono>: <Mono>itemVariance({'{ moves, from, to, price, late }'})</Mono> over
        the ledger (<Mono>loadStockMoves()</Mono>): opening = on hand at the opening count (<Mono>stockOnHand()</Mono>;
        0 when the item had no moves before, null when it had moves but no count); closing = the item&apos;s last count
        after the opening and up to the end (none: actual, variance and unexplained are null); within (opening,
        closing]: received, transfers in, transfers out (lost in transit included), waste (logged and till voids),
        adjusted, theoretical (usage moves not marked <Mono>late</Mono>, plus <Mono>late</Mono> landed here). actual =
        opening + received + transfers in - transfers out - returns - closing (returns: the <Mono>return</Mono> moves,
        phase 9b); variance = actual - theoretical;
        explained = waste - adjusted; unexplained = variance - explained, which is the closing count against the
        ledger summed over the counts in between. One price per item for the period (<Mono>pricesAt()</Mono>: the
        weighted average paid at its end, carried through the ledger, else the last paid, else <Mono>itemCost()</Mono>&apos;s
        standard). <Mono>itemFlag()</Mono>: |unexplained £| over <Mono>item_pounds</Mono> and over{' '}
        <Mono>item_pct</Mono> of theoretical (any, with none). <Mono>periodVariance()</Mono> ranks by unexplained
        pounds, adds <Mono>share_pct</Mono> (<Mono>costShare()</Mono> in <Mono>shared/costing.js</Mono>, where pounds
        meet pence), the totals, the food cost and the band. Food cost is over the same items on both sides: actual
        over the items counted at both ends, theoretical over every item sales used, so while an item sales used has
        no actual (<Mono>uncounted_used</Mono>, the period running since the latest full count) <Mono>complete</Mono>{' '}
        is false and <Mono>actual_value</Mono>, <Mono>actual_pct</Mono> and <Mono>gap_pts</Mono> are null; an item
        nobody counted that sales didn&apos;t use is in neither side. <Mono>keyIntervals()</Mono>: the figures between each pair of an item&apos;s counts.{' '}
        <Mono>isFoodSale()</Mono>: food (<Mono>itemType()</Mono> food, which is food and drink) and lines with no dish;
        never goods or services. <Mono>explainVariance(facts)</Mono> words the evidence with <Mono>EVIDENCE_KINDS</Mono>{' '}
        (label, fix, a page with no ids).
      </P>
      <P>
        <Mono>services/stockVarianceSvc.js</Mono>: <Mono>periodsForCount()</Mono> (called by{' '}
        <Mono>POST /counts/:id/approve</Mono> for a full count: the previous approved full count opens a period to it,
        an approved full count after it gets one from it, an open period it falls in is split, inside a closed one
        it makes none and says so in <Mono>period_note</Mono>; late sales landed in the running period move to the
        new one), <Mono>currentPeriod()</Mono> (since the latest approved full count, to now, not stored),{' '}
        <Mono>periodFigures()</Mono>, <Mono>foodSales()</Mono> (<Mono>dish_cost_days</Mono> of the days whose{' '}
        <Mono>stock_usage_marks.last_sale_at</Mono> is in the period, as usage is placed, plus landed late sales),{' '}
        <Mono>periodDays()</Mono> (the days whose last sale is inside, and the days wholly inside),{' '}
        <Mono>closedRanges()</Mono> / <Mono>dayInRanges()</Mono> (the hook&apos;s data, one query per run),{' '}
        <Mono>landingPeriod()</Mono> (the first open stored period after the closed one, else null: the running
        period), <Mono>itemFacts()</Mono>, <Mono>keyFigures()</Mono>, <Mono>loadReviews()</Mono>, <Mono>toReview()</Mono>.
        Late sales: <Mono>runVenueUsage()</Mono> gives a closed day whose fingerprint changed to{' '}
        <Mono>keepLateUsage()</Mono>, which works it out (<Mono>workDays()</Mono>, nothing written) and keeps the
        difference from what was kept and landed before, items and net sales, never rewriting the day; the
        day&apos;s mark takes the new fingerprint and keeps its last sale. A closed day is compared, and worked out,
        under the refunds setting its mark was made with (<Mono>keptRefunds()</Mono>: the fingerprint holds it), so
        switching <Mono>refunds_return_stock</Mono> makes no late sales. On the ledger the late items are usage
        moves at the day&apos;s last sale (<Mono>lateUsageMoves</Mono>, <Mono>late: true</Mono>), before the
        period&apos;s closing count.
      </P>
      <P>
        Routes (<Mono>routes/stockVariance.js</Mono>, under <Mono>/api/stock</Mono>): <Mono>GET
        /venues/:venueId/periods</Mono>, <Mono>GET /venues/:venueId/variance?period=&lt;id|current&gt;</Mono>,{' '}
        <Mono>GET /venues/:venueId/variance/items/:itemId?period=</Mono> (row, evidence, intervals),{' '}
        <Mono>GET /venues/:venueId/variance/key?from=&amp;to=</Mono> (at most 62 days),{' '}
        <Mono>GET /variance/by-venue?item=&amp;which=latest|current</Mono> (a closed period&apos;s row as frozen, flagged
        then), <Mono>POST /periods/:id/close</Mono> (takes the venue&apos;s usage lease, <Mono>claimVenue()</Mono>, 409{' '}
        <Mono>running</Mono> while the job holds it, so a run can&apos;t write a day&apos;s usage the frozen figures
        miss),{' '}
        <Mono>POST /periods/:id/reopen</Mono> <Mono>{'{ note }'}</Mono> (409 <Mono>later_closed</Mono> while a later
        period at the venue is closed; takes the usage lease, deletes the period&apos;s days&apos; late sales and works
        the days out again with <Mono>computeDays()</Mono>), <Mono>POST /periods/:id/items/:itemId/review</Mono>{' '}
        <Mono>{'{ reviewed, note? }'}</Mono>, <Mono>PUT /variance-settings</Mono>{' '}
        <Mono>{'{ band_pct, item_pct, item_pounds }'}</Mono> (whole). Reads are Stock view; changes Stock manage (a
        shared device only at its venue, <Mono>venueProblem()</Mono>). Pounds need Costing view; net food sales, food
        cost % and <Mono>share_pct</Mono> need till reports view too (<Mono>stockAccess().sees_sales</Mono>). Today:
        the stock source&apos;s <Mono>stock_variance_to_review</Mono> from <Mono>/venues/:venueId/today</Mono>&apos;s{' '}
        <Mono>variance</Mono> (closed in the last 60 days, flagged items not reviewed; Stock manage).
      </P>
      <P>
        Pepper: <Mono>variance_summary</Mono> and <Mono>explain_variance</Mono> (read, through these routes, names only;
        the period as latest, last_closed or current). Registry: <Mono>stock.periods</Mono>; variance and food cost are
        figures. Reports: <Mono>stock.variance</Mono> (work <Mono>stock_variance</Mono>, a row per item per period
        ending in the report&apos;s days, frozen figures for closed ones), <Mono>stock.food_cost</Mono> (work{' '}
        <Mono>stock_food_cost</Mono>, module costing, sales fields and <Mono>over_band</Mono> need till reports; a
        period with no actual food cost has a null <Mono>actual_cost</Mono>, and <Mono>actual_food_cost_pct</Mono> is
        over <Mono>net_food_sales_counted</Mono>, the sales of the periods that have one),{' '}
        <Mono>stock.variance</Mono>&apos;s <Mono>share_pct</Mono> needs <Mono>{"['costing', 'pos_reports']"}</Mono>{' '}
        (a field&apos;s <Mono>needs</Mono> may be a list: every module in it), <Mono>stock.periods</Mono>{' '}
        (the table); starters <Mono>stock_variance_by_item</Mono>, <Mono>stock_food_cost_actual_theoretical_week</Mono>.
        Tests: <Mono>shared/test/variance.test.mjs</Mono> (with the property check of 14),{' '}
        <Mono>api/test/stock-variance.test.mjs</Mono>; fixtures (late) close, review and reopen a period, and write a
        late sale (<Mono>stock_usage_late</Mono> and its items) for the tenant sweep.
      </P>
      <H3>The central kitchen (migration 420)</H3>
      <P>
        Design: <Mono>docs/INVENTORY.md</Mono> 6.5. Rules: <Mono>shared/centralKitchen.js</Mono> (<Mono>askLines()</Mono>,{' '}
        <Mono>askState()</Mono>, <Mono>changeProblem()</Mono>, <Mono>kitchenNeeds()</Mono>, <Mono>supplyProblem()</Mono>). Service:{' '}
        <Mono>services/stockKitchenSvc.js</Mono>. Tables: <Mono>central_kitchens</Mono>, <Mono>central_kitchen_items</Mono>{' '}
        (<Mono>keep_base</Mono>), <Mono>central_kitchen_venues</Mono>, <Mono>kitchen_asks</Mono> (from the kitchen, to who asked;{' '}
        <Mono>version</Mono>, <Mono>settled_at</Mono>, <Mono>closed_at</Mono>, <Mono>closed_with</Mono>), <Mono>kitchen_ask_lines</Mono>,{' '}
        <Mono>stock_transfers.ask_id</Mono>. What was sent and arrived is never stored: it is the transfers&apos;.
      </P>
      <DataTable
        head={['Route', 'Needs', 'What']}
        rows={[
          ['GET /api/stock/venues/:venueId/kitchen?day=', 'stock view', 'The kitchen\'s list up to a day: to_make, to_get_in, asks'],
          ['POST /api/stock/venues/:venueId/kitchen/asks/:askId/close', 'stock use at the kitchen', '{ version, note }: nothing more is coming'],
          ['GET, PUT /api/stock/venues/:venueId/kitchen/setup', 'stock view, manage; every venue', 'The set-up, whole. 422 supply: two kitchens for an item at a venue, or round in a circle'],
          ['POST /api/stock/venues/:venueId/transfers', 'stock use at the kitchen', 'ask: { id, version, rest: later | none }. 409 changed_meanwhile, ask_over'],
          ['GET /api/purchasing/venues/:venueId/kitchens', 'a purchasing view', 'The kitchens that supply it and what was asked for'],
          ['GET /api/purchasing/venues/:venueId/kitchens/:kitchenId and /suggest', 'view; use and stock view', 'The form; amounts from suggestFor()'],
          ['POST .../asks, PUT /api/purchasing/kitchen-asks/:askId, POST .../cancel', 'purchasing use at the venue', '409 already_asked (ask_id), changed_meanwhile, too_late'],
        ]}
      />
      <P>
        <Mono>settleAsk()</Mono> runs after every send, change and cancel of a transfer with an <Mono>ask_id</Mono>, the request
        locked before the transfer. <Mono>loadIncoming()</Mono> counts what is asked for and not sent until its day is over.{' '}
        <Mono>suggestFor()</Mono> at a kitchen takes transfers out as use and each weekday&apos;s own usual; an item&apos;s{' '}
        <Mono>since</Mono> leaves out the days before a batch was kept.
      </P>
      <H3>Food cost beyond the period (phase 6b, migration 313)</H3>
      <P>
        The rule is <Mono>shared/foodCost.js</Mono> (public): <Mono>daysFoodCost(rows)</Mono> (theoretical food cost of
        trading days from <Mono>dish_cost_days</Mono>, food by <Mono>isFoodSale()</Mono>, pounds over pence through{' '}
        <Mono>costShare()</Mono>), <Mono>weekFoodCost({'{ week, period, covers }'})</Mono> (the week&apos;s line: actual
        only from a stock period&apos;s <Mono>food_cost</Mono> when <Mono>complete</Mono>, the covering one said to be
        the period&apos;s figure, else the latest closed one named; never one made up for the week),{' '}
        <Mono>overTarget(rows)</Mono> (dishes over target from <Mono>menuMargins()</Mono> rows, one per dish at its worst
        order type, a deal at <Mono>cost_pct_max</Mono>), <Mono>targetCrossings(states, now)</Mono> (crossed, kept,
        cleared, and <Mono>rose</Mono>: kept dishes whose cost % went up; every row carries the last look&apos;s{' '}
        <Mono>prev_band</Mono> and <Mono>prev_cost_pct</Mono>),{' '}
        <Mono>marginsByMenu(rows, settings)</Mono> (<Mono>soldMargins()</Mono> per menu), <Mono>overviewWords()</Mono>,{' '}
        <Mono>varianceEvent()</Mono>. <Mono>daysFoodCost()</Mono> counts <Mono>uncosted_units</Mono> and{' '}
        <Mono>left_out_units</Mono> (open items, dishes no longer on a menu: in the net with no cost), and the week&apos;s
        line says the % reads low for either. Tests <Mono>shared/test/foodCost.test.mjs</Mono>.
      </P>
      <P>
        Service <Mono>services/stockFoodCostSvc.js</Mono> (public): <Mono>weekFigures()</Mono> (a stored period covers
        the week when its trading days, frozen or <Mono>periodDays()</Mono>, hold all seven; its food cost frozen when
        closed, else <Mono>periodFigures()</Mono>), <Mono>venueOverTarget()</Mono> (every live menu for the venue at
        every active order type, standard prices), <Mono>menuMarginsWeek()</Mono> (a dish&apos;s menu through its
        section), <Mono>setupGaps(tx, tenantId, venueId, {'{ modules }'})</Mono> (only the gaps of{' '}
        <Mono>GAP_MODULES</Mono> asked for; <Mono>path</Mono> is a menu page and <Mono>tab</Mono> one of its record&apos;s tabs; &quot;no price&quot; as the cost engine prices: an active quote of an active
        supplier, or a delivery received in the item&apos;s base unit), <Mono>stockOverview(tx, tenantId, access,{' '}
        {'{ now }'})</Mono> (each venue&apos;s own trading week, its <Mono>day_starts_at</Mono> read with the venues; a
        row&apos;s <Mono>week_start</Mono>), <Mono>tradingWeek(venue, at)</Mono> and{' '}
        <Mono>venueWeek(tx, tenantId, venueId, at)</Mono> (this week: the Monday of the week the venue&apos;s trading day
        is in, so a Monday before the day start is still last week; never <Mono>localDay()</Mono>, the calendar date,
        which is left for price creep&apos;s alert day),{' '}
        <Mono>trackCostTargets()</Mono> (events of kind <Mono>crossed</Mono>, keyed by venue, dish, band and{' '}
        <Mono>since</Mono>, and <Mono>rose</Mono>, keyed by the new cost % too),{' '}
        <Mono>sweepCostTargets(app, log, {'{ tenantIds }'})</Mono> (the job <Mono>jobs/cost-targets.js</Mono>, hourly; a
        group per transaction under an advisory lock). Since inventory phase 7b <Mono>keepCrossings(tx, tenantId, venue,
        dishes, {'{ only }'})</Mono> is the one writer of the states, under <Mono>lockCostTargets()</Mono>: the sweep calls
        it for every dish, and recipes&apos; price creep hook (<Mono>priceChanged()</Mono>) for the dishes a supplier price
        change reached, so a crossing fires once whichever is first. Table <Mono>cost_target_states</Mono> (tenant, venue, plain{' '}
        <Mono>dish_id</Mono>, band, cost %, <Mono>since</Mono>; RLS forced): the dishes the sweep last found over target,
        so the rule trigger fires once per crossing. A rule without its own % takes crossings only; one with{' '}
        <Mono>over</Mono> fires when its conditions hold now and didn&apos;t at the last look (<Mono>matches()</Mono>),
        so it tells as the dish passes its %, a rise within the band included.
      </P>
      <P>
        Routes (<Mono>routes/stockFoodCost.js</Mono>, under <Mono>/api/stock</Mono>): <Mono>GET
        /venues/:venueId/food-cost/week?start=</Mono> (Costing view and till reports view, else 403{' '}
        <Mono>sales</Mono>), <Mono>GET /venues/:venueId/margins-by-menu?start=</Mono> (Costing view; sales fields need
        till reports view; with no <Mono>start</Mono>, both are this week by <Mono>venueWeek()</Mono>), <Mono>GET /venues/:venueId/cost-targets</Mono> (Costing view), <Mono>GET /overview</Mono>{' '}
        (Stock view; food cost with <Mono>sees_sales</Mono>). <Mono>GET /venues/:venueId/variance?period=latest</Mono>{' '}
        is the newest stored period. <Mono>GET /venues/:venueId/setup-gaps</Mono> (any signed-in person: only the gaps
        whose module they manage, Stock, Recipes or Supplier orders setup) is read by the Today feed for whoever manages one
        of them (<Mono>STOCK_GAP_MODULES</Mono> in <Mono>services/opsToday.js</Mono>), whatever their Stock level, into
        the feed&apos;s <Mono>gaps</Mono>; Home asks for those modules&apos; levels (<Mono>HOME_MODULES</Mono>) and
        matches each gap&apos;s bare path (<Mono>/stock</Mono> with tab <Mono>settings</Mono>, <Mono>/recipes</Mono>,{' '}
        <Mono>/inventory</Mono>) against the person&apos;s menu. A <Mono>costing</Mono> source on Today
        (<Mono>dishes_over_target</Mono>, one card a day).
      </P>
      <P>
        Admin: <Mono>components/stock/FoodCostWeek.jsx</Mono> (the food cost widget&apos;s body; it was on the
        cash-up&apos;s week view until 28 Nov 2026, when the owner asked for the cash-up to show the cash only), <Mono>widgetTypes.js</Mono>{' '}
        (<Mono>STOCK_WIDGET_TYPES</Mono>: <Mono>stock_food_cost</Mono>,{' '}
        <Mono>stock_menu_margins</Mono> on costing; <Mono>stock_waste_week</Mono>, <Mono>stock_variance_items</Mono> on
        stock), <Mono>widgets.jsx</Mono> (the bodies, lazy), <Mono>OverviewTile.jsx</Mono> (the tile{' '}
        <Mono>stock_status</Mono>, <Mono>TILE_MODULE</Mono> stock). Rule triggers in <Mono>shared/rules.js</Mono>:{' '}
        <Mono>dish_over_target</Mono> (the sweep), <Mono>variance_over_band</Mono> (<Mono>POST /periods/:id/close</Mono>,
        keyed by the period and when it was closed), <Mono>waste_logged</Mono> (<Mono>POST /venues/:venueId/waste</Mono>,
        keyed by the entry); their <Mono>money</Mono> fields go to people with view on <Mono>money_needs</Mono> only
        (<Mono>ctx.moneyNeeds</Mono> in <Mono>send_notice</Mono>), never into an H&amp;S action, and{' '}
        <Mono>ruleNeeds()</Mono> is what the maker must view. Tests <Mono>api/test/stock-food-cost.test.mjs</Mono>;
        fixtures (late) read every route and run the sweep with low targets for a moment.
      </P>

      <H3>The forecast and suggested orders (phase 9a, migrations 319 and 320)</H3>
      <P>
        Inventory phase 9a (<Mono>docs/INVENTORY.md</Mono> 9 and 10.4, 27 Nov 2026). The rule is{' '}
        <Mono>shared/forecast.js</Mono> (public, plain ESM; it imports <Mono>shared/procurement.js</Mono>, never{' '}
        <Mono>shared/stock.js</Mono> or the cost engine): <Mono>historyDays(today)</Mono> (the 28 trading days before
        today), <Mono>weekdayUsage(history, weekday)</Mono> (the average, later weeks counting for more by{' '}
        <Mono>WEEK_WEIGHTS</Mono>, over the days of that weekday the usage job
        worked out, a day with no row of the item counting 0; else the average of every day worked out,{' '}
        <Mono>average_day</Mono>), <Mono>hasHistory()</Mono> (any use of the item on a worked-out day),{' '}
        <Mono>bookedCovers(bookings, {'{ days, now, since }'})</Mono> (booked now against the average over the same weekday
        each of the four weeks before of what had been booked by <Mono>now</Mono> less those weeks: pace, not how those
        days ended; only the weeks whose point is on or after <Mono>since</Mono>, when the venue started taking bookings,
        count, so a venue two weeks in averages two weeks, and none counting is no usual; <Mono>compareDays(day)</Mono>, the
        sales forecast&apos;s, gives other past days to compare with, each read at <Mono>now</Mono> less the gap between
        the two days, such as last year&apos;s same day for a holiday), <Mono>coversFactor({'{ booked, usual }'})</Mono> (no scaling under <Mono>COVERS_MIN_USUAL</Mono> 4,
        held between <Mono>COVERS_FACTOR_MIN</Mono> 0.5 and <Mono>COVERS_FACTOR_MAX</Mono> 2),{' '}
        <Mono>usageAtSales(history, day, outlook)</Mono> (23 Dec 2026: for each channel, use for each pound sold on it over
        the weekday&apos;s days times the sales forecast&apos;s figure for the channel, held between{' '}
        <Mono>SALES_FACTOR_MIN</Mono> 0.25 and <Mono>SALES_FACTOR_MAX</Mono> 3; null without a figure or with a rough one,
        when the covers stand), <Mono>salesOutlook()</Mono> (the day against its usual sales, in words, a share and never
        pounds), <Mono>otherUse(moves, history)</Mono> (waste and transfers out an open day, the middle of the weeks),{' '}
        <Mono>arrivingBefore(incoming, before)</Mono>,{' '}
        <Mono>forecastDay()</Mono> / <Mono>forecastUsage({'{ history, days, unit, todayDay, other }'})</Mono> (each
        day&apos;s use, none on a closed day; today&apos;s <Mono>rest</Mono> is what is left after <Mono>used</Mono> so far; the words
        &quot;Tuesdays use 6.2 kg; 18% more covers booked&quot;), <Mono>deliveryAfter(settings, date)</Mono> (the
        supplier&apos;s delivery day after its next), <Mono>windowDays(today, after)</Mono> and{' '}
        <Mono>suggestedOrder({'{ forecast, par_base, stock, quote, buffer_pct, unit, after }'})</Mono>: target = forecast
        + buffer, or the par when there is no history (<Mono>basis</Mono> <Mono>forecast</Mono> | <Mono>par</Mono> |{' '}
        <Mono>none</Mono>), packs by <Mono>packsToPar(target, quote, {'{ on_hand, on_order }'})</Mono> (so{' '}
        <Mono>fitQty()</Mono>&apos;s minimum and steps, as Fill to par), with <Mono>raised</Mono>, the{' '}
        <Mono>summary</Mono> and the <Mono>words</Mono> of the working. For the order form:{' '}
        <Mono>suggestionPacks(s, quote, quotes)</Mono> (a suggestion, in packs of <Mono>s.quote_id</Mono>, in packs of the
        price its line is on now by <Mono>convertQty()</Mono>, from <Mono>s.base</Mono> when that price is gone) and the
        waiting suggestions <Mono>waitSuggestions()</Mono>, <Mono>unwaitSuggestion()</Mono>,{' '}
        <Mono>putBackQuantities()</Mono> (<Mono>{'{ item_id: { qty, before } }'}</Mono>: a line still waiting keeps its
        before; the entry goes with its mark). Tests <Mono>shared/test/forecast.test.mjs</Mono> (dates pinned).
      </P>
      <P>
        Service <Mono>services/stockForecastSvc.js</Mono> (public): <Mono>loadHistory()</Mono> (<Mono>stock_usage_marks</Mono>{' '}
        and <Mono>stock_usage_days</Mono> of the 28 days, and today&apos;s so far),{' '}
        <Mono>bookingRows(tx, tenantId, venueId, from, to, {'{ timezone, day_starts_at }'})</Mono> (every booking on those
        trading days, cancelled too, as <Mono>{'{ day, covers, created_at, status, source }'}</Mono>: the till&apos;s day
        start, 04:00 when none; read only; the sales forecast reads it too), <Mono>loadCovers()</Mono> (those rows not
        cancelled; since is the venue&apos;s first booking&apos;s <Mono>created_at</Mono>, cancelled ones too),{' '}
        <Mono>loadIncoming()</Mono> (what is on its way with the day it arrives: purchase orders to send or sent at the
        venue, late ones included, a restaurant order&apos;s own left out when one is given, purchase orders with no
        restaurant order counted; transfers sent to it and not all received, with no day; the order form&apos;s up to par
        reads it too), <Mono>loadOtherMoves()</Mono> (waste and transfers out by trading day, a cancelled transfer
        netted off), the forecast area&apos;s <Mono>salesOutlookFor()</Mono> (<Mono>services/salesForecastSvc.js</Mono>:
        the latest run of each week when under 30 hours old, else worked out and not kept; and what the venue sold on the
        days behind; a day that sold nothing was closed), <Mono>venuePars()</Mono>,{' '}
        <Mono>loadBuffer()</Mono>, <Mono>supplierItems()</Mono> (what a supplier sells the venue as its usual price that
        is on the venue&apos;s active lists or that sales used) and{' '}
        <Mono>suggestFor(tx, tenantId, {'{ venue, supplier, items, deliveryDate, orderId, now }'})</Mono>. Nothing reads
        the clock but <Mono>now</Mono>.
      </P>
      <P>
        Routes (<Mono>routes/stockForecast.js</Mono>, under <Mono>/api/stock</Mono>): <Mono>GET
        /venues/:venueId/suggested-order?supplier_id=&amp;delivery_date=</Mono> (Stock view and view on any purchasing
        module; no prices; <Mono>delivery_date</Mono> before today 422), <Mono>GET /forecast-settings</Mono> (Stock view),{' '}
        <Mono>PUT /forecast-settings</Mono> <Mono>{'{ buffer_pct }'}</Mono> (Stock manage, whole, 0 to 200). The order
        form&apos;s <Mono>POST /api/purchasing/orders/:id/suggest</Mono> is purchasing&apos;s, on the same{' '}
        <Mono>suggestFor()</Mono> (see Supplier orders). Migration 319: <Mono>stock_settings.buffer_pct</Mono> (default 10;{' '}
        <Mono>loadStockSettings()</Mono> gives it). Migration 407: every suggestion kept in{' '}
        <Mono>supply_order_suggestions</Mono> (see Supplier orders; migration 320&apos;s columns moved there).
      </P>
      <P>
        Admin: the Stock page&apos;s Settings, Limits and orders, <Mono>Buffer</Mono>{' '}
        (<Mono>components/stock/StockSettings.jsx</Mono>);
        the order form&apos;s Suggest is purchasing&apos;s <Mono>components/purchasing/suggest.jsx</Mono>. Pepper{' '}
        <Mono>suggested_order</Mono> (read, <Mono>ai/tools/stock.js</Mono>: venue and supplier by name, the route&apos;s
        figures and words, no ids; its par for an item with no history is the highest on the venue&apos;s lists, the order
        form&apos;s the order&apos;s own list&apos;s). Report subject <Mono>stock.suggestions</Mono> (Suggested orders,
        Stock view: a derived subject over <Mono>supply_order_suggestions</Mono> and the purchase orders the order made: its own,
        those split off it, its part of one it was added to; what the
        restaurant order did, its supplier, order status, placed at, suggested by, placed, the differences, as
        suggested, received, the placed counts and the link to the order, has <Mono>needs: &apos;purchasing&apos;</Mono>, as the
        stock route needs ordering view; the measures count each line&apos;s latest suggestion, received only once none of
        its purchase orders is still to come, what was really used over <Mono>window_from</Mono> to{' '}
        <Mono>window_to</Mono> less what sales had taken on the first day before it, only once the usage job has worked
        out a day after the window), starter <Mono>stock_suggested_orders_how_good</Mono>. Tests{' '}
        <Mono>api/test/stock-forecast.test.mjs</Mono>; fixtures (late) save the buffer as it is and read a suggestion,
        purchasing&apos;s fixtures suggest on a draft.
      </P>
      <H3>Returns to the supplier on the ledger (phase 9b, migration 321)</H3>
      <P>
        Purchasing&apos;s returns (<Mono>purchase_returns</Mono>, <Mono>purchase_return_lines</Mono>; see Supplier orders,
        Returns and credit notes) are a move source: <Mono>returnMoves</Mono> in <Mono>MOVE_SOURCES</Mono> reads every
        line of a return not cancelled, in the item&apos;s base unit as it is now (as deliveries), as kind{' '}
        <Mono>return</Mono> (<Mono>MOVE_KINDS.return</Mono>, label Returned to the supplier) at the return&apos;s{' '}
        <Mono>returned_at</Mono>, <Mono>qty_base</Mono> below zero, <Mono>cost_per_base</Mono> the price paid over the
        line&apos;s pack. <Mono>MOVE_KINDS</Mono> marks <Mono>delivery</Mono> and <Mono>return</Mono>{' '}
        <Mono>paid</Mono>: their cost and value are a supplier&apos;s price, so the item history route leaves them
        out without purchasing prices (<Mono>stockAccess().sees_prices</Mono>) and the report subject{' '}
        <Mono>stock.moves</Mono> puts them in <Mono>paid</Mono> (measures Returned to suppliers and Value returned).{' '}
        <Mono>stockOnHand()</Mono> gives <Mono>returned_since</Mono>; the On hand tab and Pepper&apos;s{' '}
        <Mono>stock_on_hand</Mono> show it. Variance: <Mono>itemVariance()</Mono>&apos;s <Mono>returns</Mono> (and{' '}
        <Mono>returns_value</Mono>, money the variance routes strip without Costing view) is minus the return moves in
        (opening, closing], so a closing count that finds what the ledger expected leaves nothing unexplained; an item
        whose only move is a return isn&apos;t quiet; <Mono>itemFacts()</Mono> counts the returns behind it and{' '}
        <Mono>explainVariance()</Mono> lists <Mono>returned</Mono> evidence (fix: the Supplier orders page&apos;s Returns tab).
        A cancelled return&apos;s moves disappear (none dated at the cancelling: the goods never left). The work{' '}
        <Mono>stock_variance</Mono> and the subject <Mono>stock.variance</Mono> carry <Mono>returns</Mono>. Tests{' '}
        <Mono>shared/test/returns.test.mjs</Mono>, <Mono>api/test/purchasing-returns.test.mjs</Mono>.
      </P>
      <H3>A save sent again after a lost answer (migration 410)</H3>
      <P>
        Logging waste, sending stock and an adjustment make a new record each time, so each takes an optional{' '}
        <Mono>save_key</Mono> (a uuid its window makes, the same on every try): <Mono>POST /venues/:venueId/waste</Mono>,{' '}
        <Mono>/transfers</Mono> and <Mono>/adjustments</Mono>. The record keeps it with <Mono>save_hash</Mono>, a hash
        of the parsed body without the key (columns on <Mono>stock_waste</Mono>, <Mono>stock_transfers</Mono> and{' '}
        <Mono>stock_adjustments</Mono>, unique by group and key). <Mono>savedBefore()</Mono> in{' '}
        <Mono>services/stockSvc.js</Mono> is asked first in the save&apos;s transaction, under a lock on the key, so of
        two at once the second waits for the first. The same body again answers 200 with the record already made and{' '}
        <Mono>again: true</Mono> (201 when it is new); a changed one 409 <Mono>saved_before</Mono> with the
        record&apos;s <Mono>id</Mono> and what is saved in words (<Mono>changedSince()</Mono>). A record undone, reversed
        or cancelled lets its key go. With no key nothing is compared: Pepper&apos;s card is its own key, and other
        callers send none.
      </P>
      <P>
        The office side is the kit&apos;s: <Mono>useSaveKey()</Mono> (the key; <Mono>next()</Mono> once it is saved, or
        to save this as well) and <Mono>SaveError</Mono> (<Mono>noAnswer()</Mono> and <Mono>savedBefore()</Mono> in{' '}
        <Mono>components/kit/rules.js</Mono>); <Mono>lookAgain()</Mono> in <Mono>components/stock/shared.jsx</Mono> reads
        the list again after a lost answer. A plain form&apos;s <Mono>once</Mono> names the field its key goes in
        (<Mono>stock_waste</Mono>, <Mono>stock_transfer</Mono>).
      </P>
      <H3>Wave 6: counts, waste and transfers (migration 403)</H3>
      <P>
        Inventory wave 6 (23 Dec 2026; <Mono>docs/INVENTORY.md</Mono> 6.2 to 6.4, 10.3, 10.5). One migration,{' '}
        <Mono>403_stock_wave6.sql</Mono>.
      </P>
      <P>
        <strong>Transfers in parts, changed, cancelled as a mistake.</strong> <Mono>stock_transfer_receipts</Mono>{' '}
        (<Mono>received_at</Mono>, <Mono>received_by</Mono>, <Mono>note</Mono>, <Mono>final</Mono>) and{' '}
        <Mono>stock_transfer_receipt_lines</Mono> (<Mono>line_id</Mono>, <Mono>qty</Mono>/<Mono>unit</Mono>/
        <Mono>qty_base</Mono>), RLS forced; transfers received before got one receipt each. A line&apos;s{' '}
        <Mono>received_base</Mono> is the sum of its receipts. <Mono>POST /transfers/:transferId/receive</Mono> takes{' '}
        <Mono>final</Mono> (default true): false adds a receipt and leaves the transfer <Mono>sent</Mono>; true closes
        it (lines nothing came of read 0). The first closing receipt names every line, as before; after a part receipt
        the lines that came are enough. A line&apos;s <Mono>of</Mono> (optional, base units) is what had arrived of it
        when the window or Pepper&apos;s card was opened: under the row&apos;s lock <Mono>assertAsOpened()</Mono>{' '}
        answers 409 <Mono>changed_meanwhile</Mono> once that has changed or the line is gone, so a receipt sent again
        after a lost answer counts once; left out, nothing is compared. The page&apos;s side is{' '}
        <Mono>components/stock/transferAgain.js</Mono> (<Mono>receiptBody()</Mono>, <Mono>sinceOpened()</Mono>: the
        transfer read again says whether the last try got there), Pepper&apos;s the card&apos;s{' '}
        <Mono>pin</Mono> (<Mono>transfer_id</Mono>, <Mono>planned_lines</Mono>). A line starts at{' '}
        <Mono>toComeEntry()</Mono>: as sent, or what is still to come once some of it has arrived.{' '}
        <Mono>PUT /transfers/:transferId</Mono> (<Mono>TransferBody</Mono>, no{' '}
        <Mono>sent_at</Mono>) replaces the lines of a sent transfer nothing has arrived of (409{' '}
        <Mono>part_received</Mono> otherwise), at the sender, valued again at the sender&apos;s average at{' '}
        <Mono>sent_at</Mono>; <Mono>edited_at</Mono>/<Mono>edited_by</Mono>. <Mono>POST /transfers/:transferId/cancel</Mono>{' '}
        takes <Mono>CancelBody</Mono> <Mono>{'{ mistake }'}</Mono>: <Mono>cancel_mistake</Mono> means no moves at all
        (refused once anything arrived). <Mono>transferLineMoves()</Mono> reads <Mono>line.receipts</Mono> (each a{' '}
        <Mono>transfer_in</Mono> at its moment; <Mono>transferReceipts()</Mono>), and a cancelled transfer brings back
        only what hadn&apos;t arrived. The view gives <Mono>receipts</Mono>, <Mono>part_received</Mono>, each line&apos;s{' '}
        <Mono>to_come_base</Mono> (<Mono>stillToCome()</Mono>), <Mono>transit_hours</Mono>/<Mono>transit_late</Mono>{' '}
        (<Mono>transitAge()</Mono>, <Mono>TRANSFER_CHASE_HOURS</Mono> 24), <Mono>can_edit</Mono>,{' '}
        <Mono>can_cancel_mistake</Mono>.
      </P>
      <P>
        <strong>Notices.</strong> <Mono>GET /venues/:venueId/today</Mono> adds <Mono>outgoing_late</Mono> (sent from the
        venue, in transit past a day) and <Mono>arrived</Mono> (received in the last{' '}
        <Mono>TRANSFER_ARRIVED_HOURS</Mono>, 48, with <Mono>short_lines</Mono>); incoming carry <Mono>part</Mono> and{' '}
        <Mono>late</Mono>. <Mono>opsToday.js</Mono> (shell&apos;s): <Mono>stock_transfer_in_transit</Mono> (late) and{' '}
        <Mono>stock_transfer_arrived</Mono> (later) for Stock use. The phone&apos;s{' '}
        <Mono>/mobile/stock-transfers</Mono> (<Mono>MobileStockTransfers.jsx</Mono>, the Transfers tile) shows the same
        component; <Mono>PHONE_TABS</Mono> sends a transfers task there.
      </P>
      <P>
        <strong>Waste with options and a deal&apos;s dishes.</strong> <Mono>WasteBody</Mono> takes{' '}
        <Mono>options</Mono> ([<Mono>{'{ option_id, qty }'}</Mono>], each one of the dish&apos;s own choices by{' '}
        <Mono>itemChoices()</Mono>, 422 otherwise) and, for a meal deal, <Mono>picks</Mono> ([
        <Mono>{'{ dish_id, options }'}</Mono>], dishes on a menu, never a deal). <Mono>itemsOf()</Mono> breaks them in
        as usage from sales does. <Mono>stock_waste.options</Mono> and <Mono>picks</Mono> (jsonb, with labels and
        names) keep what was logged; the entry&apos;s name says it (<Mono>Pad thai (Egg)</Mono>). The pickers give each
        dish&apos;s <Mono>choices</Mono>. Pepper&apos;s <Mono>log_waste</Mono> takes <Mono>options</Mono> and{' '}
        <Mono>dishes</Mono> by name. The plain form leaves both out.
      </P>
      <P>
        <strong>Adjustments&apos; values in reports.</strong> <Mono>stock.adjustments</Mono> reads the work{' '}
        <Mono>stock_adjustments</Mono> (<Mono>api/src/reports/work/stock.js</Mono>): each adjustment with{' '}
        <Mono>cost_per_base</Mono> and <Mono>value</Mono> by <Mono>costLookup()</Mono> at <Mono>adjusted_at</Mono>, the
        Adjustments tab&apos;s rule; fields Cost per unit and Value, measures Value adjusted and Value taken off (Costing
        view). The link to the adjustment it reverses went (a link can&apos;t lead to a worked-out subject); Reverses
        another stays.
      </P>
      <P>
        <strong>Who counted, by reference; till PINs count.</strong> <Mono>stockPerson()</Mono> gives{' '}
        <Mono>ref</Mono>: <Mono>user:&lt;users.id&gt;</Mono> (the account, or an office PIN person) or{' '}
        <Mono>staff:&lt;id&gt;</Mono> (a till PIN person), in <Mono>ids</Mono> too. <Mono>stock_counts</Mono>{' '}
        <Mono>started_ref</Mono>, <Mono>submitted_ref</Mono>, <Mono>approved_ref</Mono>; <Mono>stock_count_lines.counted_ref</Mono>;{' '}
        <Mono>approvalProblem()</Mono> counts them among the counters. Routes never send them (<Mono>SHOWN_COLS</Mono>,{' '}
        <Mono>countView()</Mono>). Starting a count, a key count, a quick count, a line, an area done and a submit are{' '}
        <Mono>config.sharedDevice: CHECK</Mono> (<Mono>TILL_COUNTS</Mono>); a till PIN person never approves (not at
        once on a quick count, <Mono>can_approve</Mono> false, the approve route needs an office PIN).
      </P>
      <P>
        <strong>Key lists per venue, the rota, missed counts.</strong> <Mono>stock_key_lists.venue_id</Mono> (null:
        the group&apos;s; the name is unique per venue); <Mono>KeyListBody</Mono> takes <Mono>venue_id</Mono> (whole
        save), <Mono>GET /key-lists?venue=</Mono> gives the group&apos;s and that venue&apos;s. A key count keeps{' '}
        <Mono>key_item_ids</Mono> from its start, which <Mono>countScope()</Mono> reads. <Mono>stock_count_rota</Mono>{' '}
        (venue, <Mono>weekday</Mono> unique, <Mono>kind</Mono>, <Mono>key_list_id</Mono> cascading) replaces{' '}
        <Mono>stock_venue_settings.count_weekday</Mono>/<Mono>count_kind</Mono>/<Mono>key_list_id</Mono> (copied,
        then dropped); <Mono>PUT /venues/:venueId/settings</Mono> takes <Mono>{'{ rota, par_mode }'}</Mono>;{' '}
        <Mono>loadVenueSettings()</Mono> and <Mono>venueRota()</Mono> read it. <Mono>countDueOn()</Mono> returns the
        day&apos;s entry; <Mono>countClears()</Mono>; <Mono>missedCount()</Mono> finds the latest rota day in the{' '}
        <Mono>MISSED_BACK_DAYS</Mono> (7) before today with no count since that clears it. Today&apos;s route gives{' '}
        <Mono>due</Mono> and <Mono>missed</Mono>; <Mono>stock_count_missed</Mono> is a late card.
      </P>
      <P>
        <strong>The count&apos;s moment.</strong> <Mono>deliveryMoves()</Mono> puts a delivery at the moment of a count
        (not cancelled) started before it was booked in, whose line for the item (not a confirmed zero) was saved after
        it (<Mono>booked_at</Mono> keeps its own time; the label says so); the cut applies to the moved time.{' '}
        <Mono>stock_usage_days.before_qty</Mono>/<Mono>before_at</Mono>: <Mono>workDays()</Mono> splits each trading
        day at the first count moment (<Mono>countMoments()</Mono>, any count not cancelled) strictly between its first
        and last sale; a sale at the very moment is inside the count. <Mono>usageMoves()</Mono> gives two moves for a
        split day. <Mono>dayFingerprints()</Mono> carries the count moments around each day, so a count made, moved or
        cancelled works the day out again on the next run.
      </P>
      <P>
        <strong>A new venue&apos;s stock.</strong> <Mono>createStore()</Mono>&apos;s purchasing step
        (<Mono>api/src/services/storeSetup.js</Mono>, the kitchen area&apos;s) also copies, with Stock: storage areas and
        their items, the venue&apos;s own key-item lists and items, the count rota and <Mono>par_mode</Mono>{' '}
        (<Mono>copyStock()</Mono>); with Recipes, the venue&apos;s own <Mono>recipe_links</Mono> (a stream&apos;s only
        when the stream was copied); and an <Mono>inv_price_history</Mono> row for each venue price it copies.
        Tests: <Mono>api/test/stock-wave6.test.mjs</Mono>.
      </P>
      <P>
        <strong>An approval undone</strong> (inventory.count-undo, migration 404). <Mono>POST /counts/:id/undo-approval</Mono>{' '}
        (Stock manage, never a till PIN person; <Mono>{'{ note }'}</Mono> needed) sends an approved count back to{' '}
        <Mono>submitted</Mono> and appends <Mono>{'{ by, ref, at, note }'}</Mono> to <Mono>stock_counts.approval_undos</Mono>{' '}
        (the view gives <Mono>by</Mono>, <Mono>at</Mono>, <Mono>note</Mono> and <Mono>can_undo_approval</Mono>). Refused
        (409 <Mono>period_closed</Mono>) while a closed period opens or closes on it (<Mono>undoApprovalProblem()</Mono>);
        else <Mono>unmakePeriods()</Mono> (<Mono>services/stockVarianceSvc.js</Mono>) deletes its open periods, frees their
        late sales and runs <Mono>periodsForCount()</Mono> for the full count before it, which joins up to the next one
        and takes them.
      </P>
      <H3>Wave 7: usage, variance and food cost (migration 405)</H3>
      <P>
        <strong>Late sales by themselves.</strong> <Mono>stock_usage_marks.sold</Mono> keeps the lines a day was worked
        out from (<Mono>soldKey()</Mono>: what was sold, never when). On a closed day <Mono>keepLateUsage()</Mono>{' '}
        compares them with the lines now (<Mono>changedLines()</Mono>) and works only the difference out
        (<Mono>workDays()</Mono>&apos;s <Mono>sold</Mono>), lines gone since with their quantity below zero, so a
        recipe changed since is never in it. Its dishes go into <Mono>dish_cost_days</Mono> with{' '}
        <Mono>late_id</Mono> (cascading from <Mono>stock_usage_late</Mono>): the Sold tab, Dish sales, margins by menu
        and the week read them; <Mono>foodSales()</Mono>, <Mono>itemFacts()</Mono> and the Usage tab leave them out.
        A mark with <Mono>sold</Mono> null (before the migration) starts keeping its lines with nothing late.
      </P>
      <P>
        <strong>Food and drink.</strong> <Mono>shared/drinks.js</Mono> (public): <Mono>isDrinkSection()</Mono>{' '}
        (<Mono>costing_settings.drink_sections</Mono>, only the ticks that differ from the name, else{' '}
        <Mono>looksLikeDrinks()</Mono>), <Mono>saleKind(row)</Mono> food | drink | goods | null,{' '}
        <Mono>kindShares()</Mono>. <Mono>dish_cost_days.drink</Mono>, <Mono>stock_usage_days.kinds</Mono> and{' '}
        <Mono>stock_usage_late_items.kinds</Mono> hold it as worked out; usage moves carry <Mono>kinds</Mono>,{' '}
        <Mono>itemVariance()</Mono> sums them, and <Mono>periodVariance({'{ net_food_pence, net_drink_pence }'})</Mono>{' '}
        gives <Mono>food_cost</Mono> and <Mono>drink_cost</Mono> (null with no drinks) over each item&apos;s share. The
        band and <Mono>share_pct</Mono> are over both. <Mono>GET</Mono> and <Mono>PUT /api/menu-margins/drinks</Mono>{' '}
        <Mono>{'{ sections: [{ section_id, drink }] }'}</Mono> (every section; Costing view, manage) marks usage when it changes.
      </P>
      <P>
        <strong>A count in the middle of trading.</strong> <Mono>dish_cost_days.before_net_pence</Mono> and{' '}
        <Mono>stock_usage_marks.before_at</Mono> let <Mono>foodSales()</Mono> split a day&apos;s net sales at the count as{' '}
        <Mono>usageMoves()</Mono> splits its usage.
      </P>
      <P>
        <strong>The week&apos;s estimate.</strong> <Mono>weekEstimate()</Mono> in <Mono>shared/foodCost.js</Mono>:
        theoretical + waste less adjustments + losses, each count interval&apos;s unexplained loss spread over its time,
        the tail after the last count at its rate. <Mono>basis</Mono> is <Mono>period</Mono>, <Mono>key_counts</Mono> or{' '}
        <Mono>running</Mono> (<Mono>ESTIMATE_BASES</Mono>). <Mono>weekEstimates()</Mono> in{' '}
        <Mono>services/stockFoodCostSvc.js</Mono> gathers it (<Mono>keyIntervals()</Mono>, a closed period&apos;s frozen
        rows). <Mono>GET /food-cost/week</Mono> returns <Mono>estimate</Mono> beside <Mono>actual</Mono>, never in its
        place, and <Mono>drink</Mono>; <Mono>brief=1</Mono> skips the estimate, as the Overview does.{' '}
        <Mono>actual.own</Mono>: the period is this very week. <Mono>GET /venues/:venueId/week</Mono> is the
        venue&apos;s trading week (Stock or Costing view), which the widgets ask for while the dashboard is on today.
      </P>
      <P>
        <strong>The rest.</strong> <Mono>costedPart(row)</Mono> in <Mono>shared/costing.js</Mono> is the one rule for how
        much of a sold row was costed (<Mono>soldMargins()</Mono>, <Mono>engineer()</Mono>);{' '}
        <Mono>soldMargins()</Mono> gives <Mono>order_types</Mono>, <Mono>streams</Mono>,{' '}
        <Mono>costed_net_pence</Mono> and <Mono>costed_share_pct</Mono>. <Mono>marksUsageOnChange(app, {'{ only }'})</Mono>{' '}
        is on the menu routes, <Mono>markUsageDirty()</Mono> in the inventory routes (yield, unit size, import), for
        groups with recipes only. <Mono>dish_cost_days.menu_id</Mono> and <Mono>menu</Mono> keep the menu a dish sold on.
        Rules: <Mono>variance_over_band</Mono> and <Mono>waste_logged</Mono> take <Mono>item</Mono>, the latter{' '}
        <Mono>source</Mono> (<Mono>WASTE_SOURCES</Mono>); <Mono>eventFor(rule, event)</Mono> fills{' '}
        <Mono>{'{item}'}</Mono>; <Mono>services/stockWasteEvents.js</Mono> makes the events, and{' '}
        <Mono>tellVoidWaste()</Mono> tells the till&apos;s voids once (<Mono>stock_void_waste.told_at</Mono>), after the
        sweep in <Mono>jobs/stock-voids.js</Mono>. Home: <Mono>strandedLinksFor()</Mono> in{' '}
        <Mono>services/navTree.js</Mono>. Tests: <Mono>api/test/stock-wave7.test.mjs</Mono>,{' '}
        <Mono>shared/test/drinks.test.mjs</Mono>, <Mono>shared/test/foodCost.test.mjs</Mono>.
      </P>
    </section>
  )
}
