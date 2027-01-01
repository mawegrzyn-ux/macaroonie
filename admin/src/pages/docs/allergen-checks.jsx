// src/pages/docs/allergen-checks.jsx
// The Docs page's "Allergen checks" section (inventory phase 8a, migration
// 316, 27 Nov 2026; phase 8b, migrations 317 and 318: reopening on changes,
// the Today item, substitutes, calories). Docs.jsx gathers every file in this
// folder (except parts.jsx) and shows them by order, then id.
import { H2, H3, P, Mono, InfoBox, DataTable } from './parts.jsx'

export const id = 'allergen-checks'
export const label = 'Allergen and calorie checks'
export const order = 256.7

export function Section() {
  return (
    <section id="allergen-checks" data-doc="">
      <H2>Allergen and calorie checks</H2>
      <P>
        Inventory phase 8a (<Mono>docs/INVENTORY.md</Mono> 8.3, decision D6; migration 316, 27 Nov 2026): allergens on the
        supplier&apos;s product, a roll-up through recipes giving each dish&apos;s <em>suggested</em> allergens, and a check
        against what the dish <em>declares</em> (the menus area&apos;s data), which a person accepts or dismisses. Nothing
        changes a declaration by itself. Area: recipes (the product columns are purchasing&apos;s <Mono>inv_quotes</Mono>; the
        declaration is the menus area&apos;s, written through its own route). Phase 8b (migrations 317 and 318) works the
        checks out again where each change is saved, puts what it opened on Today, counts a substitute delivered, and adds
        suggested calories on the same walk.
      </P>
      <H3>Tables</H3>
      <DataTable
        head={['Table / columns', 'What']}
        rows={[
          ['inv_quotes.allergens_contains, allergens_may_contain', 'text[] of STANDARD_ALLERGENS keys (shared/menuTags.js, the menus\' 14): one list, rule 12'],
          ['inv_quotes.allergens_checked_at, _by, _source', 'when someone saved them (null = unknown: a gap, never "free"), who, and where from (a note, 300 chars)'],
          ['allergen_checks', 'one row per menu dish (plain dish_id, menu_id: no foreign keys), status open | accepted | dismissed, differences jsonb, fingerprint, suggested, declared, scopes (the scope groups with evidence), gaps, complete, decided_by / _at, note, history jsonb, worked_at. RLS forced. Unique (tenant_id, dish_id).'],
          ['allergen_checks.venue_ids, changed_at, change (317)', 'the venues the dish is sold at (Today per venue); when and what change opened it, opened it again or changed it while open (500 chars). Cleared by a decision'],
          ['inv_items.kcal_per_100g, kcal_each, kcal_source (318)', 'energy: per 100 g (per 100 ml for an item kept in ml) or, kept in each, per one, of the part used; null = unknown. The other kind of unit is refused (energyProblem()); a base unit change clears both'],
          ['calorie_checks (318)', 'one row per menu dish like allergen_checks: status, kind missing | differs | under, suggested_kcal, min_kcal, max_kcal, declared_kcal, fingerprint, complete, gaps, scopes jsonb, decided_kcal (the figure accepted, or the suggestion dismissed), decided_by / _at, note, history, venue_ids, changed_at, change, worked_at. RLS forced. Unique (tenant_id, dish_id); the nightly links sweep deletes those of dishes on no menu'],
        ]}
      />
      <H3>The rule: shared/allergenCheck.js</H3>
      <P>
        <Mono>dishItems(dishId, scope, ctx)</Mono> walks the dish on the cost engine&apos;s own walk: <Mono>usageOf()</Mono> in{' '}
        <Mono>shared/costing.js</Mono> with a <Mono>trace</Mono> (<Mono>{'{ item, recipe }'}</Mono> callbacks; without one
        the walk is unchanged), which hears of every item line, its quantity known or not, through <Mono>batchItems()</Mono>{' '}
        into prep recipes; once for the dish and once per offered option whose rule adds, swaps or is a recipe. No fourth
        walk. <Mono>scopeSuggestion()</Mono> takes each item at <Mono>chooseQuote()</Mono>&apos;s product at the scope&apos;s
        venue and its <Mono>quoteAllergens()</Mono>; <Mono>recipeSuggestion()</Mono> does the same for one recipe
        (<Mono>recipeUsage()</Mono> with the trace).
      </P>
      <DataTable
        head={['Function', 'What']}
        rows={[
          ['dishScopes(dish, ctx, venueIds)', 'each venue the dish\'s menu is sold at (a menu with a venue: that one; else every active venue), and each of the dish\'s links that applies there (a stream\'s, an order type\'s): every recipe the matrix can pick'],
          ['dishCheck(dish, results, declared, names)', 'the union over the scopes against the one declaration: missing, missing_may, weaker (always), not_found and stronger (only when every scope is complete); groups (scopes with the same suggestion, evidence and gaps), gaps once'],
          ['declaredOf(dish, tags)', 'the dish\'s dietary codes and allergen_levels by the tags\' standard_key; a tag outside the 14 is left out; removable counts as contains'],
          ['fingerprint(differences, substitutes) / checkFingerprint(check) / nextCheck(stored, check)', 'what a decision holds for (the differences, and phase 8b\'s unknown substitutes as sub:item@venue@day, or sub:item@q<quote>@day once on the list), and insert / update / delete: nothing to look at (hasReview()) deletes a row unless accepted; dismissed holds while dismissalHolds() (the same differences, no substitute that wasn\'t there); accepted with something to look at again reopens, the decision into history'],
          ['unknownSubstitutes(check) / hasReview(check)', 'phase 8b: a substitute delivered whose allergens aren\'t known (a substitute gap, or an unknown gap of a product a delivery brought) is something to look at, as a difference is: it opens a check that agreed, was accepted or was dismissed for something else; dismiss takes it (accept has nothing to write)'],
          ['acceptedLevels(declared, differences, keys)', 'the declaration\'s new levels: DIFFERENCE_KINDS[kind].suggest (null takes it off)'],
          ['checksDish(dish)', 'food dishes and (inventory.allergen-checks-wider) meal deals; goods and services declare no allergens (TYPE_SWITCHES), so they are not checked'],
          ['dishResults(dish, ctx, venueIds, mctx)', 'the check\'s input, one rule for the tab, the hook, Pepper and the reports: a meal deal by dealScopes() (dishScopes() over the links of every dish comboItemIds() finds) and dealSuggestion(); any other dish by dishScopes() and scopeSuggestion(). mctx is the deal\'s own menu\'s menuCtx() (sections a step offers)'],
          ['dealSuggestion(dealId, scope, ctx, mctx)', 'scopeSuggestion()\'s shape from each step\'s stepChoices(): a step with a minimum and no when: an allergen every choice has at the weakest shared level, some: may_contain; a step a guest may skip: may_contain. Goods and service choices hold none; a custom choice is a custom_choice gap; no choices at all a no_picks gap. Evidence lines carry step and choice (evidenceWords() says "X in Dish (Step)"). recipe { id: null, name, deal: true }. DEAL_RULE is the rule in words'],
          ['stockItemOf(dish, ctx)', 'a dish with no link at all whose barcode is an inventory item\'s (ctx.goods): dishItems() takes that item as the one entry, recipe { id: null, name, stock_item_id }, and drops the no_recipe gap. loadAllergenCtx() loads those items\' products (itemIds to loadDishCosting()), since the cost ctx holds only items recipes use'],
          ['dishesToCheck(change, ctx, menus)', 'also a dish sold as a changed item (stockItemOf()) and, with the draft menus, the meal deals holding any dish found (dealsHolding() in shared/priceCreep.js)'],
          ['checkState(row) / CHECK_STATES / checkCounts(rows)', 'what the list says of a check: its stored status, else agree only when complete, incomplete ("Not all known") while anything is unknown (never a pass), not_checkable with no recipe. The tab, its counts, the list order and Pepper all read it (rule 12)'],
          ['pickedDifferences(differences, keys)', 'the ticked allergens of the differences there are now: what the tab counts, confirms and sends'],
          ['gapAt(gap, venueNames)', 'an unknown ingredient\'s gap named at every venue it is unknown at (a scope group, the check\'s merged gaps, the recipe editor\'s venue groups), never the first venue alone'],
        ]}
      />
      <P>
        Gaps: <Mono>no_recipe</Mono>, <Mono>not_dish</Mono>, <Mono>empty</Mono> (a recipe with no ingredients),{' '}
        <Mono>draft</Mono> (a recipe Pepper wrote, <Mono>needsCheck()</Mono>: its unmatched lines are in its notes),{' '}
        <Mono>option</Mono> (an option <Mono>optionDefault()</Mono> calls a gap), <Mono>item_gone</Mono>,{' '}
        <Mono>no_product</Mono> and <Mono>unknown</Mono> (the chosen product has no <Mono>allergens_checked_at</Mono>).
      </P>
      <H3>Service and routes</H3>
      <P>
        <Mono>api/src/services/allergenCheckSvc.js</Mono> (public): <Mono>loadAllergenCtx()</Mono> (draft and live menus,
        tags, active venues, <Mono>loadDishCosting()</Mono> at the group&apos;s prices: lines don&apos;t depend on the venue,
        the product is chosen per scope), <Mono>workOut()</Mono>, <Mono>storeChecks()</Mono> (under a per-group advisory
        lock; an accepted check keeps the differences it accepted as its record), <Mono>checkRows()</Mono> (store false: a
        read-only view), <Mono>loadRecipeSuggestion()</Mono>. Checks of dishes on no menu are deleted by the nightly links
        sweep (<Mono>sweepTenantLinks()</Mono>).
      </P>
      <DataTable
        head={['Route', 'Who', 'What']}
        rows={[
          ['PUT /api/inventory/quotes/:id/allergens', 'Supplier orders setup manage', '{ known, contains, may_contain, source }, whole (strict); known false clears to unknown'],
          ['POST /api/ai/allergens/read', 'Supplier orders setup manage + Pepper', '{ quote_id, files } (photos, PDFs; up to 4, 20 MB): services/allergenReadAi.js readSpec(), askForJson() use allergen_reader, the names as data, no ids; { allergens: { key: { level, words } }, product_name, notes, said }. Nothing saved, the file not kept'],
          ['GET /api/allergen-checks?venue_id=', 'Recipes view', 'every food dish\'s check, worked out and kept; each row\'s state (checkState()); open first, then incomplete; counts (open, incomplete, dismissed, accepted, agree, not_checkable), venues, can_decide'],
          ['GET /api/allergen-checks/dishes/:dishId', 'Recipes view', 'one dish\'s check (404 for a dish on none of the group\'s menus)'],
          ['POST /api/allergen-checks/dishes/:dishId/accept', 'Recipes manage + Menus manage', '{ fingerprint, allergens }: the allergens always named (400 without; 422 nothing when none of them differs now, so ticks left from before accept nothing). GET then PUT /api/menus/:id/allergens as the person (callApi()), the dish\'s whole levels (every tag, rule 13); the draft only, no publish; 409 changed when the fingerprint differs'],
          ['POST /api/allergen-checks/dishes/:dishId/dismiss', 'Recipes manage + Menus manage', '{ fingerprint, note } (note required)'],
          ['POST /api/allergen-checks/dishes/:dishId/reopen', 'Recipes manage + Menus manage', 'a dismissal taken back, into history'],
          ['GET /api/allergen-checks/recipes/:recipeId', 'Recipes view', 'a recipe\'s own suggestion at each active venue, venues with the same answer together'],
        ]}
      />
      <H3>Opened again on a change (phase 8b, migration 317)</H3>
      <P>
        One hook, <Mono>allergensChanged(tx, req, change)</Mono> in <Mono>allergenCheckSvc.js</Mono>, called after the change
        in its own transaction (a savepoint: a failure is logged and the change is saved; never in a dry run). change:{' '}
        <Mono>{'{ kind, itemIds, quoteIds, recipeIds, dishIds, optionIds, venueIds, supplier, on, deleted }'}</Mono>.{' '}
        <Mono>dishesToCheck()</Mono> (<Mono>shared/allergenCheck.js</Mono>) finds the dishes: price creep&apos;s index{' '}
        <Mono>dishesUsing(itemIds, recipes, links, {'{ recipeIds }'})</Mono> (<Mono>shared/priceCreep.js</Mono>, up through
        prep recipes), the dishes offering an option whose rule adds or swaps in one of them (<Mono>optionsUsing()</Mono>), and
        the dishes named. Meal deals aren&apos;t checked, so <Mono>dealsHolding()</Mono> adds nothing. Their checks are kept by{' '}
        <Mono>storeChecks(..., {'{ cause }'})</Mono> and <Mono>storeCalorieChecks()</Mono>: a check inserted, reopened or
        whose open differences (or unknown substitutes) change is marked (<Mono>changed_at</Mono>, <Mono>change</Mono>:{' '}
        <Mono>changeWords()</Mono>). Both are worked out on every change, but <Mono>changeMarks(kind)</Mono> says which is
        marked: the allergen check by every kind but item, the calorie check by recipe, link and item only (options and
        supplier products aren&apos;t in the calories). A decision clears it. Today (<Mono>checksToReview()</Mono>,{' '}
        <Mono>caloriesToReview()</Mono>) lists only dishes still on a menu&apos;s draft.
      </P>
      <P>
        More hooks (inventory.allergen-hooks-more, 23 Dec 2026): kinds <Mono>menu</Mono> and <Mono>venue</Mono>. Menus&apos;{' '}
        <Mono>PATCH /api/menus/:id</Mono> and a release restored (<Mono>savedWithChecks()</Mono>: the dishes whose{' '}
        <Mono>menuDishKeys()</Mono> differ before and after, <Mono>changedDishes()</Mono>), <Mono>PUT /api/menus/:id/allergens</Mono>{' '}
        (the dishes sent; <Mono>recheck: false</Mono> from an Accept, which records its own decision) and the new{' '}
        <Mono>PUT /api/menus/:id/items/:itemId/calories</Mono> (one dish&apos;s calories, inventory.one-dish-calories: Accept on a
        calorie check uses it, never the whole-tree save). <Mono>venueAdded(tx, req, venueId)</Mono> from{' '}
        <Mono>POST /api/venues</Mono> and a store opening&apos;s create. Pepper&apos;s menu tools save through the menus routes.
        Rule events (inventory.allergen-notices, migration 380): <Mono>recheck()</Mono> returns one event per marked check and
        venue (<Mono>allergen_check_opened</Mono>: venue, dish, menu, change, differences), kept on{' '}
        <Mono>req.ruleEvents</Mono> and fired after a successful answer by <Mono>firesRuleEvents(app)</Mono> (price creep&apos;s{' '}
        <Mono>firesCostAlerts()</Mono> fires them too where it is registered). A duplicated menu&apos;s dishes get copies of the
        decided (not open) allergen and calorie checks (<Mono>copyRecipeLinks()</Mono>).
      </P>
      <DataTable
        head={['Kind', 'Called from']}
        rows={[
          ['quote', 'routes/inventory.js: POST /items/:id/quotes, PATCH /quotes/:id (price, pack, on or off, supplier, name or code), DELETE /quotes/:id, PUT /quotes/:id/venue-prices, POST /price-update, POST /import; routes/purchasing.js POST /pos/:id/price-list (venueIds the delivery\'s venue only for a venue\'s own price: a company price or one added is every venue\'s)'],
          ['quote_allergens', 'PUT /api/inventory/quotes/:id/allergens'],
          ['preferred', 'PUT /api/inventory/items/:id/preferred (price creep isn\'t told: it compares prices with their history; the hourly sweep sees that crossing)'],
          ['supplier', 'PATCH /api/suppliers/:id switching is_active; DELETE /api/suppliers/:id (its prices go by ON DELETE CASCADE: the item ids are read first and passed as itemIds, deleted: true)'],
          ['substitute', 'receiveInto() (POST /pos/:id/receive, a delivery without an order) when a line is, or was, Substituted'],
          ['recipe', 'PUT /api/recipes/:id, PATCH /:id/active, DELETE (the dishes its links and rules reached)'],
          ['link', 'PUT /api/recipe-links/dishes/:id/cell, DELETE /links/:id, POST /bulk, POST /dishes/:id/recipe'],
          ['option_rule', 'PUT /api/recipe-options/rules, DELETE /rules/:id'],
          ['item', 'PATCH /api/inventory/items/:id (energy or base unit), POST /items/:id/units, PATCH /units/:id (a size): calories'],
        ]}
      />
      <P>
        Substitutes: <Mono>loadSubstitutes()</Mono> reads, per venue and item, the latest received line in the last{' '}
        <Mono>SUBSTITUTE_DAYS</Mono> (14) days; when it is Substituted, <Mono>substituteKnown()</Mono> says whether the line&apos;s
        supplier price is what came (its code, else its name, is the invoice&apos;s: as the price list&apos;s Add leaves it).
        Known, its allergens count at that venue beside the chosen product (evidence says &quot;a substitute delivered&quot;);
        unknown, a <Mono>substitute</Mono> gap (with <Mono>venue_id</Mono> and <Mono>day</Mono>), which{' '}
        <Mono>unknownSubstitutes()</Mono> counts as something to look at, so the check opens and goes on Today.{' '}
        <Mono>checkView()</Mono> carries them as <Mono>substitutes</Mono> (the tab&apos;s Delivered instead card); its{' '}
        <Mono>fingerprint</Mono> is <Mono>checkFingerprint()</Mono>, and dismiss takes a check with only a substitute.
      </P>
      <H3>Calories (phase 8b, migration 318): shared/calorieCheck.js</H3>
      <P>
        The trace of <Mono>usageOf()</Mono> / <Mono>recipeUsage()</Mono> carries each item line&apos;s <Mono>qty</Mono>: its
        usable base quantity (the line&apos;s, before its yield is bought) times its share of the batch (<Mono>tr.eat</Mono>{' '}
        carries a prep recipe line&apos;s own yield). Without a trace nothing changes. <Mono>dishEnergy()</Mono> sums{' '}
        <Mono>qty x energyOf(item).per_base</Mono> for one serving (no options), with <Mono>usageOf()</Mono>&apos;s quantity
        gaps and <Mono>no_energy</Mono>; <Mono>recipeEnergy()</Mono> for the editor (a portion; one of what a prep makes, or
        100 g / 100 ml of a prep made in g or ml, <Mono>per</Mono> &quot;per 100 g&quot;, since a gram&apos;s figure in whole kcal
        is wrong). The editor&apos;s linked dishes are each <Mono>dishEnergy()</Mono> at the link&apos;s own scope (rounded once).
      </P>
      <DataTable
        head={['Function', 'What']}
        rows={[
          ['calorieCheck(dish, results, declared, names)', 'over dishScopes(): suggested = the highest complete scope; min, max, spread; lower = the highest known part; difference missing | differs (outside withinTolerance(): 10%, at least 10 kcal) | under (incomplete, the known part already over the declaration)'],
          ['calorieFingerprint(check) / nextCalorieCheck(stored, check)', 'kind:declared:suggested:lower; a dismissal holds while the kind and declared figure are the same and the figure stays within the tolerance of decided_kcal; accepted with a difference again reopens'],
          ['calorieMoved(fingerprint, check)', 'a change marks an open check only when its difference moved past the tolerance'],
          ['energyOf / energyProblem / energyWords', 'an item\'s figure for its kind of unit; validation; words'],
        ]}
      />
      <DataTable
        head={['Route', 'Who', 'What']}
        rows={[
          ['GET /api/allergen-checks, /dishes/:id', 'Recipes view', 'each row carries calories (calorieView(): state by checkState(), difference, groups with their top lines, gaps, decision, change)'],
          ['POST /dishes/:id/calories/accept', 'Recipes manage + Menus manage', '{ fingerprint }; 422 incomplete with gaps; GET /api/menus/:id then PATCH it with menuSaveBody() as the person (the only route that writes menu_items.calories: every field sent back), the draft only'],
          ['POST /dishes/:id/calories/dismiss, /reopen', 'Recipes manage + Menus manage', '{ fingerprint, note }; a dismissal taken back'],
          ['GET /api/allergen-checks/summary?venue_id=', 'Recipes view', 'Today\'s source (services/opsToday.js allergen_checks, module recipes): the marked open checks and calorie checks at the venue, can_decide; read only'],
          ['GET /api/allergen-checks/recipes/:id', 'Recipes view', 'also calories: the recipe\'s energy and its linked dishes\' declared figures'],
        ]}
      />
      <InfoBox type="warn">
        Accepting goes through the Allergens by dish page&apos;s <Mono>PUT /api/menus/:id/allergens</Mono>, not the whole-tree menu
        PATCH: that route writes only the dishes sent (<Mono>docs/claude/areas/menus.md</Mono>: a new place that edits dish
        tags writes only the dishes it changed), with each dish&apos;s every tag. Pepper&apos;s <Mono>find_dishes</Mono> reads
        the live release, so allergy answers change only when the menu&apos;s allergens are published.
      </InfoBox>
      <H3>Admin, Pepper, reports</H3>
      <P>
        Admin: <Mono>components/purchasing/allergens.jsx</Mono> (<Mono>QuoteAllergensModal</Mono>, lazy from{' '}
        <Mono>pages/Inventory.jsx</Mono>), <Mono>components/recipes/Allergens.jsx</Mono> (the tab, lazy at{' '}
        <Mono>?tab=allergens&amp;check=</Mono>; <Mono>RecipeSuggestion</Mono>, lazy in the recipe editor; its sentences are <Mono>marginWords.js</Mono>:{' '}
        <Mono>differencesSay()</Mono>, <Mono>checkTodo()</Mono>, <Mono>acceptSays()</Mono>, and a test holds that none of them calls
        a dish safe or free from anything). Pepper (
        <Mono>api/src/ai/tools/recipes.js</Mono>): <Mono>allergen_check</Mono> (read, Recipes view) and{' '}
        <Mono>read_product_allergens</Mono> (destructive: a typed word signs the reading off; the card pins the reading; <Mono>modules: [&apos;purchasing_setup&apos;]</Mono>, so
        the connector, the supplier price record and <Mono>what_can_i_do</Mono> offer it on Supplier orders setup manage, what its run
        checks; its link is <Mono>/inventory?q=</Mono> the item&apos;s name, which the Items and prices page searches). <Mono>accept_allergen_check</Mono> (wave 10,{' '}
        <Mono>tools/costingChanges.js</Mono>; destructive with a typed word, <Mono>chatOnly</Mono>) sends <Mono>POST /dishes/:id/accept</Mono> with the named
        allergens and the check&apos;s fingerprint; it can&apos;t run without its card. Accepting over a dismissed check is 409 <Mono>dismissed</Mono>: it is opened again first. In the tab,{' '}
        <Mono>CheckDetail</Mono> is keyed by the check&apos;s fingerprint, so what is ticked starts again when the check changes.
        Reports: subject{' '}
        <Mono>recipes.allergen_checks</Mono>, the allergen fields on <Mono>purchasing.prices</Mono>, starters{' '}
        <Mono>dishes_with_allergen_differences</Mono> and <Mono>items_with_unknown_allergens</Mono>. Registry:{' '}
        <Mono>recipes.allergen_checks</Mono>; <Mono>read_product_allergens</Mono> on <Mono>purchasing.prices</Mono>. Tests:{' '}
        <Mono>shared/test/allergenCheck.test.mjs</Mono>, <Mono>api/test/allergen-checks.test.mjs</Mono>.
      </P>
      <P>
        Phase 8b: the tab&apos;s <Mono>CaloriesCard</Mono> (keyed by its fingerprint), the Changed and Calories picks of{' '}
        <Mono>allergen-filter</Mono> (<Mono>&amp;changed=1</Mono>, Home&apos;s link), <Mono>RecipeCalories</Mono> in the editor&apos;s card, and purchasing&apos;s{' '}
        <Mono>EnergyForm</Mono> in <Mono>components/purchasing/units.jsx</Mono>. Reports: subject{' '}
        <Mono>recipes.calorie_checks</Mono>, Allergen checks&apos; <Mono>change</Mono> / <Mono>changed_at</Mono>, the energy
        fields on <Mono>purchasing.items</Mono>, starters <Mono>dishes_with_calorie_differences</Mono> and{' '}
        <Mono>items_with_no_energy</Mono>. Registry <Mono>recipes.calorie_checks</Mono>. Tests:{' '}
        <Mono>shared/test/calorieCheck.test.mjs</Mono>, <Mono>api/test/allergen-reopen.test.mjs</Mono>,{' '}
        <Mono>api/test/calorie-checks.test.mjs</Mono>.
      </P>
      <P>
        inventory.allergen-checks-wider and inventory.allergen-reports (23 Dec 2026, migration 399):{' '}
        <Mono>workOut(bundle, {'{ dishIds, perVenue }'})</Mono> adds each row&apos;s <Mono>kind</Mono> (dish or deal) and, with{' '}
        <Mono>perVenue</Mono>, <Mono>venues: [{'{ venue_id, check }'}]</Mono> (<Mono>dishCheck()</Mono> over that venue&apos;s
        scopes only); <Mono>checkRows()</Mono> passes it on. Report works in <Mono>api/src/reports/work/recipes.js</Mono>{' '}
        (<Mono>ALLERGEN_WORKS</Mono>): <Mono>allergen_venues</Mono> (subject <Mono>recipes.allergen_venues</Mono>, one row per
        dish per venue, the state there and the dish&apos;s stored decision; read only, never stored) and{' '}
        <Mono>allergen_gaps</Mono> (subject <Mono>recipes.allergen_gaps</Mono>, one row per gap per dish per venue, from the
        check&apos;s own gaps). Starters: <Mono>allergen_checks_by_venue</Mono>; <Mono>items_with_unknown_allergens</Mono> now
        reads <Mono>recipes.allergen_gaps</Mono> (reasons unknown, no_product, substitute), Recipes view. Migration 399 adds{' '}
        <Mono>calorie_checks.difference</Mono>: <Mono>storeCalorieChecks()</Mono> writes <Mono>calorieWords()</Mono> there and
        the Calorie checks subject reads it, no longer the words again in SQL. The tab shows <Mono>DEAL_RULE</Mono> on a
        deal&apos;s check (<Mono>checkView().kind</Mono>) and names a group&apos;s source (&quot;from the dishes it holds&quot;,
        &quot;sold as it is bought&quot;); Pepper&apos;s <Mono>allergen_check</Mono> gives <Mono>meal_deal</Mono>. A deal&apos;s
        suggestion carries <Mono>ceiling</Mono> (the strongest any choice holds): <Mono>dishCheck()</Mono> never says
        &quot;stronger&quot; where it is contains, and <Mono>differenceText(..., {'{ deal }'})</Mono> words it as the deal&apos;s
        dishes. A deal has no calorie check (<Mono>checkView().calories</Mono> is null). inventory.partial-accept-memory:{' '}
        <Mono>allergen_checks.left_unticked</Mono> (migration 399, <Mono>[{'{ key, allergen, by, at }'}]</Mono>) is written
        by <Mono>POST /accept</Mono> with the differences not ticked; <Mono>checkView().left</Mono> is{' '}
        <Mono>leftOnPurpose(differences, left_unticked)</Mono> (by <Mono>differenceKey()</Mono>, the fingerprint&apos;s own
        part), and <Mono>CheckDetail</Mono> starts those unticked with who left them (<Mono>allergen-left</Mono>). Tests:{' '}
        <Mono>shared/test/allergenDeals.test.mjs</Mono>, <Mono>api/test/allergen-deals.test.mjs</Mono>.
      </P>
    </section>
  )
}
