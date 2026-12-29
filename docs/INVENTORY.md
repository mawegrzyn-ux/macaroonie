# Inventory: recipes, costing, stock and variance

**Status: phases 1 to 3 built on 27 Nov 2026 (recipes and the cost engine, migrations 298 to 301; links to
dishes with the variation matrix, option rules and menu margins, migrations 302 and 303; recipes read in by
Pepper, drafts, recipes from dishes and coverage by sales, migration 304; see "Phase 1 as built", "Phase 2 as
built" and "Phase 3 as built" under section 11). Phase 4 built on 27 Nov 2026: 4a (stocktake, the ledger, adjustments:
the stock module, storage areas, counts by area with approval, migrations 305 to 307; see "Phase 4a as built") and 4b
(waste with its reasons and the till's voids marked wasted, transfers between venues, migrations 308 and 309; see "Phase
4b as built"). Phase 5 built on 27 Nov 2026 (usage from sales: stock on hand takes sales off, dish margins as sold,
order up to par; migration 311; see "Phase 5 as built"). Phase 6 built on 27 Nov 2026: 6a (stock periods, variance by
period, food cost actual and theoretical, the Variance tab, explain_variance, Today's variance to review; migration 312;
see "Phase 6a as built") and 6b (the Cash Recon week line, the stock and costing dashboard widgets and the Overview tile,
Today's dishes over their cost target and Home's set-up gaps, the rule triggers; migration 313; see "Phase 6b as built").
Phase 7a built on 27 Nov 2026 (menu engineering from real sales, cost scenarios at the real mix, Push prices into a
menu's draft; migration 314; see "Phase 7a as built") and 7b (price creep and cost alerts on every supplier price change,
the rule trigger from the same place, Pepper's `why_cost_changed`; migration 315; see "Phase 7b as built"), so phase 7 is
built. Phase 8a built on 27 Nov 2026 (allergens on supplier products and Pepper's spec sheet reader, the roll-up
through recipes, the check against declared allergens with accept and dismiss, the Allergens tab, `allergen_check`
and the reports; migration 316; see "Phase 8a as built") and 8b (checks worked out again where each change is saved
and put on Today, a substitute on a delivery counted, suggested calories checked against the declared figure;
migrations 317 and 318; see "Phase 8b as built"), so phase 8 is built. Phase 9a built on 27 Nov 2026 (the forecast from
usage and covers booked, Suggest on the order form with each suggestion kept beside what was ordered, Pepper's
`suggested_order`, the report Suggested orders; migrations 319 and 320; see "Phase 9a as built") and 9b (returns to the
supplier and credit notes against a delivery, the stock out as a return move on the ledger and variance's returns term
from it, Pepper's `start_return`, Today's credit notes still owed after 14 days, the report Returns to suppliers;
migration 321; see "Phase 9b as built"), so phase 9 is built: **phases 1 to 9 are built; phase 10 is left** (a plan, not
estimated). The decisions in section 12 are taken as
recommended, D1 to D12.** The owner's ask when building started: "recipes variations, per revenue stream/order type
matrix, and per location (or ability to link a different recipe to menu items in different locations)",
"stock take module" and "reports". The variation matrix is part of phase 2's links (5.4).

The owner's ask: "lets plan inventory solution. I am copying below COGS tool i built in the past.
analyse, and prepare plan and solution document", then "deep dive on the solution". The COGS tool
is the owner's earlier product, COGS Manager (a multi-market web app that costs menus from
ingredients, vendor prices and recipes, with stock management, allergens, HACCP, audits and an
assistant around it). This document says what of it Macaroonie should take, what Macaroonie
already has, and how to build the rest on what is here.

Where the facts come from: the purchasing, menus, till, cash and reports code and notes as they
stood on 26 Nov 2026 (migration 296 the highest), and a research briefing on how the leading
restaurant inventory products work (`reports/Inventory research briefing.md`, with its sources
and what it could not confirm).

## 1. The short version

- **Macaroonie already has the purchasing half** of COGS Manager: inventory items, suppliers,
  several prices per supplier with a preferred one per venue, order lists and pars, purchase
  orders, receiving with temperature checks, invoices read by Pepper, barcodes, a simple stock
  count and stock on hand. It has the selling half too, and better: real menus, options, meal
  deals, tax by order type, a real till, kiosks, online orders and imported sales.
- **What is missing is the middle: recipes.** Nothing links a dish to the items it uses. Until it
  does there is no dish cost, no margin, no usage from sales, and stock on hand cannot take sales
  off (`SALES_COUNTED = false` in `services/stockSvc.js`).
- **The prize COGS Manager could not reach is actual against theoretical.** It had no till, so its
  sales mix was typed in. Macaroonie knows every dish sold with its options, so it can say what
  should have been used, compare it with what the counts say was used, and put a pound figure on
  the gap per ingredient and per venue. Operators new to this start about 8.7% above theoretical
  food cost (Rosnet, 5,281 sites); closing that gap is where the money is.
- **Build order:** recipes and one cost engine; margins per menu; stock operations (counts by
  area, waste, transfers); usage from sales; variance; then menu engineering, allergen checks and
  suggested orders. Nine phases, about 10 to 13 hours of agent time on the current scale
  (section 11).
- **The design rule above all:** the effort of keeping it up decides whether it is used. Recipes
  come in by Pepper reading what the group already has, the dishes that sell most are costed
  first, daily counts are a short list, and nothing blocks trading.

## 2. COGS Manager, epic by epic

| COGS Manager | Macaroonie today | Verdict |
|---|---|---|
| 1 Auth, users, RBAC, market scope | Auth0, roles, module permissions with View / Use / Manage, venues per person | Have. Add modules for recipes, costing and stock (10.1). |
| 2 Markets, FX, tax per price level, price levels, units, categories, locations and Centres, COGS thresholds | A tenant is one master franchisee; venues carry a currency; tax by venue, revenue stream and order type (`taxFor()`); units g, kg, ml, cl, l, each; flat inventory categories | Take: thresholds, per-item unit conversions, storage areas (the useful part of Centres). Leave: FX and a USD base (D8). |
| 3 Ingredients, vendors, price quotes, preferred vendor, nutrition lookup | `inv_items`, `suppliers`, `inv_quotes` (pack, price per pack ex VAT), venue prices, `inv_preferred`, price history, one choosing rule `chooseQuote()` | Have, and richer (packs, venue prices, out of stock). Add: yield, conversions, allergens. Nutrition later. |
| 4 Recipes, sub-recipes, cost per portion, coverage, market and price-level variations | Nothing | **Build. The core.** Venue variations as an option (D2). |
| 5 Sales items (recipe, ingredient, manual, combo), modifier groups, combos | Menus, an option group library, per-dish option prices, prefixes (No, Light, Extra, On the side), meal deals with steps, goods and services | Have, richer. Build the link from each to recipes (5.4). |
| 6 Menus, COGS % and GP per item and price level, display currency, Menu Engineer (sales mix, scenarios, what-if, push prices), step by step explanation | Menus with one price per dish per menu; tax by order type; real sales | Build margins, engineering from real sales, scenarios, the explanation. Leave display currency. |
| 7 Password-protected share links for reviewers | Kiosk design share links only | Leave. A saved scenario can be exported to Excel. |
| 8 Allergens per ingredient, matrices, roll-up through recipes | Allergens declared per dish (`menu_item_dietary`: contains, may contain, removable), matrix and lookup pages | Take the roll-up as a check on what is declared, never as the declaration (8.1, D6). |
| 9 HACCP: equipment, temperatures, CCP logs | Food safety logs, checklists, delivery checks tied to receiving | Have. |
| 10 Stock Manager: ledger, levels per Centre, POs, GRN, invoices, credit notes, waste, transfers, stocktake, adjustments | POs, receiving (also without an order), invoices read by AI, a single-step count, stock on hand = last count + received | Build: waste, transfers, stocktake with areas and approval, adjustments, returns. Keep the documents as the truth (6.1). |
| 11 QSC audits | Checklists and the H&S action log | Not inventory. Its own backlog item if wanted. |
| 12 Dashboards and KPIs | Dashboards engine, report widget, Overview tiles | Have. Add widgets and tiles (10.3). |
| 13 AI import wizard, data transfer, Excel export | Inventory and price list imports, readers through `askForJson()` | Have the pattern. Add a recipe reader (5.6). |
| 14 Pepper | Pepper, with classes, cards, Undo, forms, rules, an evaluation set | Have. Add tools (10.4). |
| 15 Knowledge base | Help search (`how_do_i`) | Not inventory. |
| 16 Translations | Menu translations for kiosks | Have. Recipes are not translated. |
| 17 POS and kiosk mock-ups | The real till and kiosk | Have. |
| 18 Media library | Have | Recipe photos use it. |
| 19 Audit trail | Pepper's activity record, price history, till events | Partly. Stock documents carry who and when. |
| 20 Dev and PM tooling | Backlog, issue log, changelog | Have. |

### What COGS Manager got right, to keep

- **One price rule feeding every cost** (the preferred quote per market). Macaroonie's
  `chooseQuote()` is that rule already, per venue.
- **Coverage**: showing which recipe lines have no price, and how much of the catalogue is costed.
- **Sub-recipes** that nest, costed by their yield.
- **Variations** of a recipe for a market or a price level. Here that is a venue (D2).
- **Thresholds with colours** against a target cost %.
- **The explanation of a cost, step by step.** It also makes Pepper's answers checkable.
- **Scenarios** that never touch the live menu until pushed.
- **Documents with states and numbers** for stock (transfers in two steps, stocktakes approved).

### What to do differently

- **Yield, not waste added on.** COGS Manager costs a line as `base_qty x (1 + waste%)`. That
  understates the cost: with 20% trim, a usable kilo needs 1.25 kg bought (1 / 0.8), not 1.2.
  The standard is edible portion cost = as purchased cost / yield % (section 5.2).
- **Yield in two places**: trim loss on the item (peeled onion), and cooking loss on the batch
  recipe (a stock that reduces). COGS Manager had one waste % per ingredient.
- **No typed-in sales mix.** The mix is what the tills sold.
- **No FX or base currency.** Money stays in the venue's currency, as purchasing and the till
  keep it. A group trading in two currencies sees figures per currency, as reports do today.
- **No "sales item" layer.** The menu's dishes, options and deals are the sellable catalogue.
  COGS Manager needed sales items because it had no menu system; adding one here would be a
  second catalogue to keep in step.
- **Stock per venue, not per Centre** (D4). Storage areas order the count sheet; they do not hold
  separate stock, so staff never have to record moving a box from the walk-in to the line.
- **Allergens are not derived and published.** A roll-up from ingredients is a check and a draft
  for a person to approve (8.1).

## 3. What Macaroonie has today

Purchasing (`docs/claude/areas/purchasing.md`):

- `inv_items`: name, category, `base_unit` (g, ml or each), storage (ambient, chilled, frozen),
  code, barcode, the group's own fields. **No price, yield or conversion.** Mass, volume and count
  never convert into each other (nothing says 1 each = 150 g).
- `inv_quotes`: a supplier's pack (`pack_count` x `pack_qty` `pack_unit`, `pack_base_qty` in the
  item's base unit), `price` per pack ex VAT in pounds to 4 places, `vat_rate`, product code and
  name, barcode, out of stock until. A venue's own price in `inv_quote_venue_prices`.
- The price for an item at a venue is `chooseQuote()` (`shared/procurement.js`): the venue's
  preferred quote, else the group's, else the cheapest per base unit at that venue's price.
- `purchase_order_lines`: the pack, `price` at ordering (never changes), `received_qty`, and what
  the invoice said (`invoice_price`). **Price paid = `invoice_price`, else `price`.**
- `stock_counts` / `stock_count_lines` (migration 287): a count replaces the quantity outright.
  `stockOnHand({count, receipts, usage})` is the one rule; `usage` is always empty today.
  "Correct the delivery" re-runs receiving, so on hand changes back in time.
- Not there: waste, transfers, returns and credit notes, a stock task on Today, a dashboard tile.
- Modules: `purchasing`, `purchasing_setup` (View shows prices: `seesPurchasingPrices()`),
  `purchasing_approve`. None has a Use level.

Menus (`docs/claude/areas/menus.md`):

- **No shared dish library.** Each menu's dish is its own `menu_items` row. The same burger on
  three menus is three rows with three ids.
- **The menu save deletes and re-inserts the tree under the same ids.** So nothing may point at a
  dish with a foreign key (it would be deleted or cleared on every save). Duplicating a menu gives
  every dish a new id. A release keeps the draft's ids. Tills sell from the live release.
- Option groups and their options are a tenant-wide library with stable ids. A dish's own one-off
  options have no stable id: sales name them `v:<label>`.
- `menu_variant_groups.variation_type` (modification, side, addition; migration 206) was added
  "for stock" and is unused. It is the hook for option recipes.
- One price per dish per menu, in integer pence, VAT included. The VAT rate depends on the venue,
  revenue stream and order type (`taxFor()` in `shared/tax.js`), so the same dish has a different
  net price eating in and taking away.
- A meal deal is a dish of kind combo with steps in `combo` jsonb; `shared/combos.js` prices it.
- Dishes have a type (food, goods, service), a product code and a barcode (feature 48).
- Allergens: 14 standard ones, declared per dish. Nothing at ingredient level.

Sales (`docs/claude/areas/till.md`, `docs/SALES_IMPORT.md`):

- A sold line is `pos_check_lines` (item id, qty, net) for checks that are closed and lines not
  voided. **Options and meal deal picks are only in `pos_checks.state.lines[]`** (`modifiers`:
  group id, option id, prefix, depth, one entry per pick; `combo`: each step's dish with its own
  modifiers). No table holds them.
- A void after sending carries `waste` (the dish had been made).
- A trading day is a `pos_days` row; `businessDate()` gives its date. Sales can arrive late: a hub
  or a till working offline sends events later, and imported sales sync later.
- Kiosk orders are till checks. Online orders are not: `order_items` has the dish id, options by
  label only, and meal deal parts.
- GloriaFood orders are by name only, with no dish ids.
- Loyverse and Square sales are in `ext_checks` with `ext_line_parts` mapped to our dishes and
  options (`mapCheck()`); a mapped meal deal does not say which dishes filled it.
- The kitchen logs remakes by dish name, not id (`kds_log`).
- Measured size: ten venues for a year is about 438,000 checks and 1.08 million lines.

Around it:

- No COGS, gross profit or cost of sales figure anywhere, including Cash Recon.
- No sales forecast. There are future bookings, a 7-day weather forecast and past sales by weekday.
- Every tenant is self-contained. Recipe packs (5.7) are the one thing passed from a group to another, by consent.

## 4. Principles

1. **One cost engine** in `shared/costing.js`, used by the API, the pages, reports, Pepper and the
   usage job (rule 12). No page works a cost out for itself.
2. **Documents are the truth; stock is worked out from them.** A delivery, a count, a waste entry
   and a transfer are each a record with who and when. On hand and the ledger are read from them,
   as the till's figures are read from its events. Nothing writes a stock level directly.
3. **Money as each side keeps it.** Costs in pounds to 6 places per base unit, like purchasing.
   Sales in integer pence, like the till. They meet in the margin, in one function.
4. **Nothing blocks trading.** Stock may go negative; that is shown as a sign of a missed
   delivery or a wrong recipe. A dish with no recipe sells and is listed as uncosted.
5. **Links to menu rows are plain ids**, cleaned up by a sweep, never foreign keys.
6. **Setup by reading, checked by a person.** Pepper reads recipe sheets and proposes; nothing it
   reads is live until someone accepts it.
7. **Effort follows value.** Coverage is measured by sales value, so the first ten recipes are the
   ten that matter most. Daily counts are a short key-item list.

## 5. Recipes and costing

### 5.1 Items gain units and yield

New on `inv_items`:

- `yield_pct` numeric, default 100: the usable share after trimming (an onion, 88).
- `count_unit` and `recipe_unit`: the unit the item is usually counted and used in.
- `shelf_life_days` once opened or prepped (for labels, later). *Not built in phase 1: recipes carry
  `shelf_life_hours`; the item's waits for labels.*

New table `inv_item_units` (item, name, `base_qty`): the item's own units beyond the standard
ones. "1 each = 150 g" for an item kept in grams; "1 slice = 20 g"; "1 tbsp = 15 ml";
"1 portion = 180 g". The standard units (g, kg, ml, cl, l, each) keep working through `UNITS`.
One function, `toBase(qty, unit, item)`, converts; a unit that does not fit is refused by name
("Cheddar has no size for a slice"), which is the most common reason recipes fail to cost in
other products.

### 5.2 The cost of an item

Three costs per item per venue, each from data already kept:

| Cost | Rule | Used for |
|---|---|---|
| **Standard** | `chooseQuote()`'s quote at the venue's price, per base unit | Recipes and menu margins: what the dish costs at today's agreed price |
| **Last paid** | the latest received line's `invoice_price`, else `price`, per base unit | Price creep ("the invoice was dearer than the list") |
| **Average** | the weighted average of what was received, per venue | Stock value, usage and variance in pounds |

`itemCost(item, venue, basis)` in `shared/costing.js` returns the cost per base unit and where it
came from. The average is worked out from receipts over a window (D1 settles the default basis).

**As purchased to edible portion:** `cost per usable base unit = cost per base unit / (yield % / 100)`.

### 5.3 Recipes

`recipes`: name, `kind` (dish or prep), category, what it makes (`yield_qty` + unit for a prep
recipe; portions for a dish recipe), `loss_pct` (cooking loss on the batch), method, photo, shelf
life, notes, a code, `status` (draft or live), `variant_of` (a variation: the recipe it varies).
*As built (phase 1): no `venue_id` on the recipe. A variation (a takeaway version, one venue's own way)
is a recipe of its own grouped under the one it varies; which variation a dish uses at which venue and
for which revenue stream or order type is decided by the links (5.4, phase 2), so one variation can serve
several venues and one venue several variations.*

`recipe_lines`: the recipe, sort order, **an item or a prep recipe**, quantity and unit, an
optional yield for this line (when this recipe trims harder than usual), a note.

Rules:

- Prep recipes nest (a sauce in a marinade in a dish), to five levels; a recipe inside itself is
  refused on save.
- A line's cost: `toBase(qty, unit) / line or item yield x item cost`.
- A prep recipe's cost per unit: `total cost / (yield_qty x (1 - loss %))`.
- A dish recipe's cost per portion: `total cost / portions`.
- **Coverage**: `recipeCost()` returns the cost and the list of what it could not cost (no price,
  no conversion, a prep recipe with nothing in it). A recipe with gaps shows a partial cost marked
  as such, never a confident wrong number.
- A line's unit is free text: a unit the item doesn't know is a gap named on the page, never a
  refusal (a reader will bring units nobody has defined yet); deleting an item's own unit that a recipe
  uses is what is refused.
- Recipes are group-wide; cost differs per venue because prices do. A venue with a different
  method or product gets its own version (D2).

### 5.4 Linking recipes to what is sold

**Dishes.** `recipe_links`: recipe, the menu dish's id (plain), portions (default 1). One recipe
serves the same dish on every menu: each menu's dish links to it. To keep that easy:

- A dish with no link is matched to recipes by product code, then name (`matchThing()` in
  `shared/itemMatch.js`), and offered ("Link 14 dishes to their recipes").
- Duplicating a menu copies its dishes' links to the new ids (the duplicate route already keeps a
  map of old to new ids).
- A link whose dish has gone is shown as "no longer on a menu" and cleared by a sweep.

**Options.** `recipe_option_rules`: an option from the library (stable id), optionally for one
dish only, and what it does:

- **adds** lines (extra cheese: 30 g cheddar),
- **removes** an item from the dish's recipe (no onion),
- **swaps** one item for another (oat milk for milk, same quantity or a stated one),
- **scales** the recipe (large: 1.5),
- **is a recipe of its own** (a side),
- **nothing** (well done).

The group's `variation_type` sets the default: addition adds, side is a recipe, modification
scales or swaps. Prefixes follow from the option's own lines: No removes them, Light halves them,
Extra doubles them, On the side changes nothing. A dish's own one-off options are keyed by dish
and label, as sales name them. *As built (phase 2): with no rule an addition adds nothing and a side has
no recipe, so both are gaps until a rule says what; a modification changes nothing. The option's own lines
are the recipe's lines of its item when the recipe has them (No onion), else what its rule adds.*

**Meal deals.** A deal has no recipe. Its cost is the sum of the dishes picked, each with its own
options. Where the picks are not known (a margin page, an imported sale), the cost is shown as a
range, and as "typical" from what guests actually pick once there are sales.

**Goods and services.** A goods dish with a barcode matching an inventory item links to it one to
one (a recipe of one line, made automatically). A service has no recipe and no stock.

### 5.5 The engine

`shared/costing.js`, plain ESM, no database:

- `toBase()`, `itemCost()`, `recipeCost(recipe, ctx)`, `dishCost(dish, selection, ctx)` (the dish's
  recipe, its options' rules, a deal's parts), `usageOf(dish, selection, ctx)` (the same walk
  returning quantities per item instead of money: one walk, two uses), `explain()` (the steps as
  rows a page or Pepper can show), `margin({ gross_pence, vat_rate, cost })`.
- `ctx` holds the recipes, links, option rules, items, units and the venue's chosen prices, loaded
  once per request by `loadCosting(tx, tenantId, venueId)`.

**Margin:** `net = gross - vatIncluded(gross, rate)`; `GP = net - cost`; `cost % = cost / net`.
The rate is `taxFor()`'s for the chosen order type, so the page has an order type switch.

### 5.6 Getting recipes in

- **Pepper reads recipes**: a spreadsheet, a PDF, a photo of a recipe card, or pasted text.
  `recipeReadAi.js` follows the invoice reader: one `askForJson()` call under `/api/ai/`, items
  sent as refs, never ids; it answers lines with quantities and units, matched to inventory items
  by code then name, with what it could not match listed. The result is a **draft** recipe.
  Nobody's dish is costed from a draft as if it were finished; a person opens it, fixes the gaps and makes it
  live. *As built (phase 3): a draft Pepper wrote (`recipes.source` reader or pepper) is costed with the gap
  "not checked yet", so it and every dish linked to it show as partly costed and coverage counts them as not
  costed; a draft a person made (a copy, a variation) is costed as before. The reader also takes a spreadsheet
  (Excel or CSV, read to rows), and a prep recipe in the same file is named by its place in the answer. Lines
  not matched go into the draft's notes in the words read.*
- **From the dish**: "Make a recipe for this dish" opens the editor with the dish's name and its
  options listed for rules.
- **Typical yields**: Pepper may suggest a yield for a common ingredient when asked; it is marked
  as a suggestion until saved. *As built: Suggest a typical yield in the item's Units and yield card, on the
  fast model; nothing records that a saved yield came from Pepper.*
- **Coverage by sales** (phase 3, principle 7): the share of the last 30 days' sales that can be costed, from
  the till (test sales left out, D10), kiosks, online orders and other tills; a dish sold counts at its venue,
  revenue stream and order type when its recipe there has no gaps and its options have rules. One rule,
  `salesCoverage()` in `shared/costing.js`, for the Recipes page, the report subject and Pepper. *As built:
  the 30 days up to yesterday, as a report's Last 30 days; services, dishes on no menu and our own open
  items (no dish) are left out, only another till's line with no dish is sent to the Item mapping; sales in
  pounds need till reports view everywhere.*
- **Order of work**: the Recipes page opens on "Costed: 62% of last 30 days' sales" with the
  uncosted dishes sorted by sales value, the same idea as the item mapping coverage.

### 5.7 Recipe packs from a franchisor to its franchisees

*Story `inventory.franchisor-recipes`. Written 26 Dec 2026 before the code, attacked by two skeptics and
changed before it was built (last paragraph).*

One group publishes recipes as a pack; another takes the ones it wants as its own. It is the only place
where one group's data is given to another, so the wall comes first and the comfort second.

**The pack.** An owner or admin with Recipes Manage names a pack and picks recipes. The prep recipes they
use come with them. Publishing keeps a numbered copy that never changes (the database refuses an update):
each recipe's name, kind, category, portions or yield and loss, shelf life, method, photo and lines (item,
quantity, unit, what that is in the item's base unit, usable part, line note), and each item's name, base
unit, usable part and what one weighs. Only live recipes in use, with every line's amount known, can go out; anything else
is named and stops the publish. The page shows what goes out before the button, and points at words in it
that look like a supplier, a price, an allergen claim or a file's address: a person says they have read them.
Later edits go nowhere until the next publish, and a publish that changes nothing is refused.

**The link, by consent on both sides.** The franchisor makes a code for one pack and one group: 80 random
bits, good once, for 14 days, stored as a hash, shown once, sent only in a request's body. It passes the code
on itself. An owner or admin of the other group types it in, sees who it is from, the pack's name and what
the other side will see, and accepts. A platform admin who isn't one of the group's own owners or admins can
do neither. A wrong, used, expired or ended code, one's own, or one of a practice group all get the same answer. Either
side ends the link at any time. From then on nothing arrives; what was taken stays.

**What never crosses.** Franchisor to franchisee: supplier and price fields, costs, margins, targets, stock,
sales, venues, people, a recipe's notes and code, its variations and dish links, allergens, calories, and
every id: recipes, items and the pack are known by a one-way key made from their id. (Words a person typed in a name,
a method or a line note go as typed; that is what the reading before a publish is for.) Franchisee to
franchisor: only the group's name as it was when it accepted, that day, and that it ended. Not which recipes it took, which version it
has, who did it, or what it changed. The franchisee reads that sentence before accepting.

**Matching items** comes first and is saved by itself, so nothing is lost when a take is refused. Each item
of the pack is matched to one of the franchisee's in use (never one merged away or a prep batch). One item with
exactly that name, measured in the same kind, is filled in; anything else a person picks, or adds as a new
item (Items and prices Manage, through that page's own route). A saved match holds while the name, unit,
usable part and weight of both sides are as they were when it was saved; when one changes it is asked again.
Where the usable part differs the person says which counts, and theirs is written on the line. Where what one
weighs differs or isn't known, the page says so. An amount is written as the pack has it when the
franchisee's item gives the same size for that unit, else in the pack's base unit, else it is refused with what to do.

**Taking.** Recipes Manage, and every venue. A recipe comes with every prep recipe under it that is new or
changed, so the two never sit on different versions. Everything picked is worked out as it will be, checked
together (nesting, kept batches, the franchisee's own recipes that use a changed prep), and written in one go or
not at all; a refusal names every recipe in the way. Only what the page showed is written (the version and each
recipe's stamp are sent back).

- A first take makes a **draft** marked as from the pack: not costed as finished, and unknown for
  allergens, until a person checks it and makes it live, there or with a tick on the page saying they have.
- It never replaces a recipe the franchisee made. One of the same name stays, and the new one gets the
  pack's name behind its own.
- A prep recipe in two packs of one franchisor is one recipe. A version published before the one taken is never offered.
- Photos: made again as a new picture (no camera data) at publish, kept where no address reaches, and
  written into the franchisee's own library when taken. Only pictures of the franchisor's own library go.

**A new version is an offer.** For each recipe: what the pack changed since the version taken (against the
copy kept with the franchisee, never an old version of the franchisor's), and what the franchisee changed itself
(against the recipe as it was written, merges followed). Taking replaces ingredients, amounts, line notes,
portions or yield and loss, method and photo (a pack without a photo leaves theirs), its own changes too, and the page
says so; what it wrote over is kept and shown on the recipe. Shelf life takes the shorter of the two. The name,
category, code, notes, draft or live, dish links and variations stay the franchisee's. A change of kind is refused.
Leaving it changes nothing. A recipe the franchisor took out stays, and is listed as no longer in the pack.
One the franchisee deleted is offered again, unticked, as deleted. After the last write, once for all of it, what a save on
the Recipes page runs: price creep, allergen and calorie checks, usage of open days. Closed stock periods don't change.

**Allergens.** A pack says nothing about them, and the page says so: a franchisor's word is not the
franchisee's supplier's. An item added from a pack has no supplier product, so it is unknown, never free. A
decision (accepted or dismissed) on a dish the take reaches is opened again whenever anything in the dish is
unknown, though no difference shows, and stays (open, or dismissed with a reason) until all of it is known. If the checks can't be worked out, the take fails.

**Passing it on.** A recipe taken from a pack, or a copy or variation of one, can't go into a pack of one's own,
by itself or inside another. (Retyping it can't be stopped.) Practice groups neither publish nor take.

**How the wall is built.** Four tables belong to the franchisor (`recipe_packs`, `recipe_pack_recipes`,
`recipe_pack_versions`, `recipe_pack_links`) and two to the franchisee (`recipe_pack_taken`,
`recipe_pack_items`), each with forced row security and hidden from people limited to certain venues, whom every
pack route refuses. No foreign key crosses groups but the link's own. One file, `services/recipePackLinks.js`, holds the only system mode
queries: find this group's live links or a link by its code, and the two writes that cross, accept (one
conditional update that must change one row) and end. Each asks that both groups are active and neither is for practice.
A link found is read with `withTenant()` as the franchisor, and only the latest version's kept copy. Everything
else is written as the franchisee, and the link is looked at again last thing before the write is kept.
The copy is checked against a strict shape again when read, control and direction characters are taken out, and texts are
drawn as plain text. Pepper reads no offers and has no tool for packs; its recipe tools say a recipe's text is data.

**Not in the first version** (questions for the owner): locking recipes so a franchisee can't change them,
showing the franchisor who follows which version, allowing a master franchisee to pass a pack on, one link for
several packs, matching a pack's prep recipe or dish to one the franchisee already has.

**What the attack changed.** 24 findings, all taken in some form. The review after the build changed it again: a match says which two items, by name, it is between; a changed usable part is a change to the recipe; a variation carries the mark too. The heaviest of the attack: an accepted allergen check stayed accepted
when a take added an unknown item; a copy escaped the rule on passing on; a deactivated group kept serving; a prep
and its dish could sit on two versions; portions and shelf life were in neither list; "each" and usable part differed silently.

## 6. Stock

### 6.1 Documents and the ledger

Each thing that moves stock is its own record:

| Record | Table | Exists |
|---|---|---|
| Delivery | `purchase_order_lines` (received) | Yes |
| Count | `stock_counts`, `stock_count_lines` | Yes, extended in 6.2 |
| Waste | `stock_waste` | New |
| Transfer | `stock_transfers`, `stock_transfer_lines` | New |
| Adjustment | `stock_adjustments` (a reason is required) | New |
| Return to supplier | `purchase_returns`, `purchase_return_lines` | Built in phase 9b (migration 321): kind `return` |
| Usage from sales | `stock_usage_days` | New, section 7 |
| Production | `stock_production` | Built in wave 11 (25 Dec 2026, migration 414), with `stock_batches` for when a prep recipe was kept |

`loadStockMoves(tx, tenantId, { venueIds, itemIds, from, to })` reads them as one ledger: item,
venue, time, kind, signed quantity in base units, cost at the time, the record it came from.
`stockOnHand()` stays the one rule and takes the moves: last count + everything since. A levels
table is added only when a venue's history makes the read slow; the plan does not start with one,
because two stores of the same number drift.

Corrections follow the documents: a delivery is corrected by "Correct the delivery" (as now), a
waste entry is undone within its day or reversed by a new entry, a count is replaced by counting
again until it is approved.

### 6.2 Stocktake

- **Storage areas** per venue (`stock_areas`: Walk-in, Dry store, Bar; drag to order) with the
  items in shelf order (`stock_area_items`). An item can be in two areas; the count adds them.
- **Kinds**: a full count, or a **key-item count** from a saved short list (proteins, cheese,
  what goes missing). In a key-item count what is not counted is left alone. In a full count
  what is not counted is listed to be confirmed as zero.
- **Several units on one line**: 2 cases + 3 each + 400 g, kept as typed and as the base total.
- **Draft, submitted, approved.** A draft autosaves and two people can count different areas.
  Approval is Manage; counting is Use. Approval can be by a second person only (a setting).
- **Blind count** as a setting: the expected quantity is hidden while counting.
- **On the phone**: the count page by area, with the Office app's scanner finding the line.
- The count shows **expected against counted** with the value of the difference before approval.

### 6.3 Waste

`stock_waste`: venue, time, trading day, **an item, a prep recipe or a dish** (a wasted dish or
batch is broken into its items by the recipe), quantity and unit, reason, cost at the time, who,
a note, a photo. Reasons are a list the group edits (`waste_reasons`), each marked with WRAP's
three kinds: spoilage, preparation, plate.

- A till void marked wasted counts as waste by itself: the dish was made, so its usage stands and
  it shows in the waste report with the void's reason. Nobody enters it twice.
- Logging waste is Use, on the phone or by Pepper ("we dropped a tray of 12 chicken thighs").
- Waste is **explained** loss: variance shows it beside the unexplained part.

### 6.4 Transfers, adjustments, returns

- **Transfers** between venues of the same group, in two steps: sent (leaves the sender), received
  (arrives, with quantities that can differ; the difference stays on the transfer as lost in
  transit). Cancelling a sent transfer brings the stock back. Valued at the sender's average cost.
- **Adjustments** for what fits nothing else, always with a reason.
- **Returns and credit notes** against a delivery: lines, a reason, credit expected and received.
  Receiving's line statuses (short, damaged, missing) stay as they are. *Built in phase 9b (migration 321): a return is
  against one booked-in delivery, its lines that delivery's (never more than arrived, less what other returns took), each
  with a reason (damaged, wrong item, short dated, quality, other) and the credit expected at the price paid; open, sent
  (emailed with a PDF or marked sent), credited (the credit note's number and amount) or refused; cancelled moves nothing.
  The stock goes out when the return is made (a `return` move), and variance's returns term reads the same moves. A
  damaged line can start a return filled in.*

### 6.5 The central kitchen

*Story `inventory.central-kitchen`. Written 26 Dec 2026 before the code and built the same day (migration 420); what attacking it
changed is at the end.*

One venue makes food and supplies the others. Everything that moves stock exists: a batch is made with
`stock_production`, food travels as a `stock_transfers` transfer. What is missing is the asking. So this adds the
set-up, what a venue asked for, and the kitchen's list. **No new kind of stock move, no stored figure of what was
sent or arrived**: both are read from the transfers.

**Set-up** (Stock, Settings, Central kitchen; Stock Manage and every venue). None to begin with.
- `central_kitchens`: the venue, on or off, the weekdays it delivers, days' notice and the time to ask by. These have
  a supplier's names (`delivery_days`, `lead_days`, `cutoff_time`), so `deliveryDayProblem()`, `nextDeliveryDate()` and
  `deliveryAfter()` work on them as they are. The clock is the kitchen's.
- `central_kitchen_items`: what it supplies (kept prep batches and items), each with what it keeps back for itself
  (`keep_base`; a kitchen that also sells needs some left).
- `central_kitchen_venues`: whom it supplies. Never itself. A venue may have more than one kitchen, and a kitchen may
  be supplied by another, but one item comes to a venue from one kitchen only, and never round in a circle (A sends B
  chicken, B sends A chicken: nobody buys it). The save refuses both.

**The venue asks** (Supplier orders, Order: "Ask <kitchen>", above the order lists; Supplier orders Use). A request
of its own, `kitchen_asks` and `kitchen_ask_lines`, not a restaurant order: batches have no supplier price, by a
database rule, and a purchase order has a number, a price, an email and an invoice this must not have. No approval:
nothing is bought. The form shows each item's on hand, what is on its way, the usual amount from the order lists and
what was asked for last time. Suggest is `suggestFor()` with the kitchen as the supplier and an item's own count unit as
the pack; with nothing to go on (no history, no usual amount) it is what was asked for last time. Saved with one button.
- One open request for a venue, kitchen and day: a second person is shown the one there is (409 `already_asked`). The
  window's `save_key` answers a save sent twice.
- It can be changed until the time to ask by has passed or something was sent, whichever is first, and cancelled until
  something was sent. After that the venue rings the kitchen, which sends what they agree. Every change, send and
  cancel raises the request's `version`; a change or a send made from an older one is refused (409 `changed_meanwhile`),
  so two cooks never send the same request twice. The request is always locked before its transfer.

**The kitchen's list** (Stock, Kitchen: a tab only a central kitchen has, on the phone too; Stock View to see, Use
to act). A day at a time, up to and including that day:
- *To make* (kept batches): asked for and not sent yet, plus what is kept back, less what is on hand, plus what those
  batches need of other kept batches. An item never counted there, or below zero, gets no figure but "Count it first":
  either way the sum would be wrong. Log a batch opens the Prep window filled in with it.
- *To get in* (bought items): the same sum, with nothing to log.
- *To send*, by venue: each line asked for, sent so far and still to send. Send opens the transfer window filled with
  what is still to send (no more than there is, where that is known), changed freely. The transfer keeps `ask_id`.
- Sending asks one thing when a line is short: is the rest coming later, or is this all. "This is all" closes the
  request (`closed_at`, `closed_with` the transfer). Nothing more is coming closes one with no transfer.

**Closing by itself.** `askState()` in `shared/centralKitchen.js`, from the request and its transfers: asked, part
sent, on its way, arrived, cancelled, not coming. A line's sent and arrived are the sums over its transfers; of a
cancelled one only what had arrived counts, the rest is owed again. `settled_at` (everything sent) is worked out again
after every send, change and cancel (`settleAsk()`); it is not a person's closing. Cancelling the transfer a request
was closed with opens it again; "Nothing more is coming" stays. An opened one may sit beside a newer one for the same
day. The venue sees "asked 5 kg, 4 kg sent, 3 kg arrived" and which lines came short.

**On its way.** `loadIncoming()` counts what was asked for and not sent yet, on its day, beside purchase orders and
transfers, so Suggest and up to par never order it twice. Only until its day is over: one forgotten must not hide the
need for ever. The request being changed is left out of its own sum.

**Who supplies an item at a venue.** With a kitchen supplying it, the kitchen does: the supplier order form marks it
"From <kitchen>", and Fill, Suggest and Pepper's suggested order leave it out. It can still be typed in.

**Money.** Food goes at what it cost the kitchen: the transfer's own cost (`itemCostsAt()`). No charge or
mark-up between venues, and no kitchen labour: the owner's decision (28 Dec 2026, "Cost is enough").

**Kept for the whole group.** A kept prep recipe takes the batch off at every venue that sells it (item 550). At a
venue that makes its own, batches are logged there as now, and what it made and what it was sent are one average. A
venue that does neither goes below zero. Choosing it by venue isn't needed for this to work, and it would change what
every past sale took off, so it is left out: the set-up names the open venues that aren't supplied and have logged no
batch in 28 days.

**The forecast.** At a kitchen, `suggestFor()` takes transfers out as use (chicken only passed on would read as never
used) and each weekday's own usual, not scaled by sales or opening times: it may sell nothing, and prep is done on closed
days. At the venue, a batch has history only since it was last kept: marked days before that would read as no use.

**Changes after the fact.** An item no longer supplied, a venue no longer supplied, a kitchen switched off: nothing new
can be asked for; what was asked for stays on the list until it is sent or closed, and the tab stays while there is any.
A batch a kitchen supplies, or that is on an open request, can't be stopped being kept, and such an item can't be merged:
take it off first (the refusal says so). An item once asked for is switched off, never deleted. A transfer with a
request can't be sent to another venue by a change.

**Venues per person.** `kitchen_asks` has both ends (`from_venue_id` the kitchen, `to_venue_id` who asked), class
`ends`, its lines `parent`. The kitchen sees the other venue's name and what it asked for, never its stock. Asking and
changing go by the asking venue and Supplier orders, not its Stock level, as a delivery booked in does; everything else is
the kitchen's (`venueProblem()`, under `/api/stock/venues/:venueId/kitchen`). A kitchen is named by its own id, never its
venue's. `central_kitchens` and its items are `shared`; `central_kitchen_venues` is `venue`, so the database keeps whom
else it supplies from someone limited.

**Told.** Home, at the kitchen: requests to send today or late. At the venue (Supplier orders' own card, as whoever asks
may not have Stock): a request that closed short or isn't coming, for two days; what is on its way is the transfer's card.

**Not in this version**: delivery rounds, planning from the forecast, ingredients short for what was asked for, lots,
Pepper tools, a printed pick list.

**What attacking it changed** (two reviewers, 24 findings, before any code): what arrived of a cancelled transfer
counts; `version` against two cooks; a person's closing kept apart from everything sent; no make figure for an item not
counted; use at the kitchen; a forgotten request; loops; merges, deletes and stopping a batch refused; who may ask; what
a limited person can read.

## 7. Usage from sales

`usageOf()` turns one sold dish with its options into quantities of items. A job
(`api/src/jobs/stock-usage.js`, one run claimed in Postgres as the other jobs are) works out each
venue's trading day:

| Channel | Read from | Notes |
|---|---|---|
| Till and kiosk | `pos_checks.state` of closed checks on the day | Lines not voided. *As built: voids marked wasted are left out too: they are waste already (phase 4b), so variance counts them in waste, not usage.* Options and deal picks come from the state; generated test sales are left out. |
| Online orders | `order_items` with the counted statuses | Dish by id; options by label matched within the dish's groups; deal parts as stored. |
| Loyverse, Square | `ext_line_parts` of sales not cancelled | Dish and option ids from the mapping. A mapped deal uses its typical picks. Refund receipts give stock back only when a rule says the goods came back (off by default). |
| GloriaFood | `gloriafood_orders` that count | *Built 25 Dec 2026 (migration 413):* its dishes through the item mapping by name; one not mapped is listed as sold without a recipe, never guessed; at a venue that rings the orders up on another till too they take nothing off. |
| Remakes | `kds_log` | *Built 25 Dec 2026 (migration 413):* a dish the kitchen made again, with its line's options, for no money: in usage and the week's food cost, never in what sold. |

It writes `stock_usage_days` (venue, day, item, quantity, cost at the average, how much came from
each channel) and `dish_cost_days` (venue, day, dish, quantity sold, net sales, theoretical cost,
how many were uncosted). The second feeds margins by day without walking recipes again.

- **Late sales**: the job recomputes any open day whose sales changed (the last 14 days), so a hub
  that syncs the next morning is picked up.
- **Changed recipes**: saving a recipe or an option rule marks the venue's open days for
  recomputing, as a mapping rule does for imported sales. Days inside a closed period are never
  changed: what arrives late lands in the next period, marked.
- **Size**: a day's checks for ten venues is about 1,200 states to read; the job is light.
- With usage in place `SALES_COUNTED` turns on: stock on hand becomes last count + received +
  transfers in - transfers out - waste - usage, and "sales aren't taken off" disappears.
- **Remakes** are usage since 25 Dec 2026 (migration 413): the log keeps the dish, the line and the
  quantity, read from the ticket by the cloud.

## 8. Variance, margins and the menu

### 8.1 Actual against theoretical

A **period** runs between two approved full counts at a venue (`stock_periods`: opening count,
closing count, the frozen figures). For each item:

```
actual usage      = opening + received + transfers in - transfers out - returns - closing
theoretical usage = usage from sales in the period
logged waste      = waste entries in the period
variance          = actual - theoretical              (in units and in pounds)
unexplained       = variance - logged waste
```

- Shown ranked by pounds, not percent, with each item's share of the venue's food sales; then by
  venue ("which site loses most on chicken").
- A band the group sets (default 1 point of sales for the venue, and an item rule: over 3% and
  over £50) decides what is flagged.
- Key-item counts give the same figures daily for the short list.
- Closing a period freezes its figures, like a Z. Reopening is Manage and leaves a note.
- **Actual food cost % = actual usage in pounds / net food sales.** It goes to a dashboard widget and the reports (a Cash Recon week
  line was built in 6b and taken off on 28 Nov 2026: Cash Recon shows the cash only). Theoretical cost % sits beside it. *As built (phase 6b): a week
  rarely starts and ends on a count, so the week line shows the week's own theoretical food cost (from usage
  from sales) and an actual only from a stock period: the one whose trading days hold the whole week (said to
  be the period's figure), else the latest closed period, named with its dates; never an actual made up for
  the week.*
- Pepper's `explain_variance` lists the evidence for a flagged item: dishes sold without a recipe
  that use it, deliveries corrected after the count, negative on hand during the period, a unit
  that changed, waste logged, and transfers not received.
- *As built (phase 6a): adjustments explain their part like waste (explained = waste - adjusted,
  unexplained = variance - explained), so unexplained is what the counts found against the ledger;
  transfers out include what was lost in transit; one price per item for the period (the average
  paid, else the last paid, else the standard price); net food sales are food and drink by the
  catalogue's type (goods and services out), so "food cost" is food and drink cost. Both band
  rules flag gains as well as losses. The actual food cost % is given only when every item sales
  used has actual usage, so both sides cover the same items: the period running since the latest
  full count shows theoretical only until the next full count (review fixes).*

### 8.2 Menu margins and engineering

- **Menu margins page**: a menu, a venue and an order type; every dish with its price, net, cost,
  GP in pounds and cost %, coloured against the thresholds; options with a price show their own
  margin (extra cheese sells at 80p and costs 21p). Uncosted dishes are listed, not hidden.
  *Built in phase 2, with a revenue stream and live or draft too. A dish has one price on a menu; only the
  VAT changes with the venue, stream and order type.*
- **Why this number**: the step by step explanation from `explain()`.
- **Engineering from real sales**, per section, over a period, by Kasavana and Smith:
  - popular = a dish's share of units is at least 70% of an equal share (0.7 / number of dishes);
  - profitable = its GP in pounds is at least the section's average GP per unit sold;
  - stars, plough-horses, puzzles, dogs. Pounds of margin lead; cost % is shown beside.
- **Scenarios** (`cost_scenarios`): change prices or costs by a figure or a percentage, for a dish,
  a section or all; see the weighted cost % and GP at the real mix; save, reopen, export. **Push
  prices** writes the new prices into the menu's draft through `menuSaveBody()`; publishing stays
  a separate, deliberate step.
- *As built (phase 7a): engineering is `engineer()` in `shared/engineering.js` over `dish_cost_days` (usage from sales);
  a section's dishes are those that sold in the period; a day's row with any unit not costed is left out of GP and
  counted for popularity; a meal deal rung up as a deal is one dish of its own section (its picks add no units to theirs; an automatic deal found among dishes rung up one by one is a discount over them, which count in their own sections). Scenarios
  (`shared/scenarios.js`) work on the menu's draft at today's standard prices, weigh by the units sold at the scope
  over the last 1 to 93 days, cost a meal deal at its typical picks (a cost change reaches it through its picks) and
  leave a dish with no cost out of both sides. A dish has one price on a menu (no venue, stream or order type price),
  so Push prices writes the dish's own price, and a dish priced by its options gets those options' prices as its own;
  it goes through the menus routes as the person (Costing and Menus manage), after a preview, and never publishes.*
- **Price creep**: when a price changes (a price list, an invoice applied), the dishes whose cost %
  crosses a threshold are listed, on the page and as a Today item; a rule trigger lets a group ask
  to be told ("when a dish goes over 35%, tell the owner"). *As built (phase 7b): one hook, `priceChanged()`, after every
  supplier price write in purchasing's routes (a price added or edited, a venue's own price, the inventory import, a
  supplier's price list by code, an invoice's prices applied), in the same transaction; only the dishes whose recipes use
  the changed items (and the meal deals holding them) are costed, before (the price history as it was) and after; a
  crossing is the hourly sweep's (`targetCrossings()`), recorded in `cost_alerts` with what moved, and the sweep's
  `cost_target_states` is kept by the same function, so the rule fires once whichever notices first. The Today item
  extends the dishes over target card rather than adding one. A change of usual supplier, a price switched off, a recipe or a
  menu price is no price change: the sweep sees those, with no alert.*

### 8.3 Allergens, calories, labels

- **Allergens are kept on the supplier's product** (`inv_quotes`), because two suppliers' soy
  sauces differ: contains, may contain. Pepper can read them from a product spec when asked. *Built in phase 8a
  (migration 316): the 14 keys of the menus' `STANDARD_ALLERGENS`, when they were checked (none: unknown, a gap,
  never free) and a source note; the spec reader answers contains, may contain, free or not said with the words
  read, and the person saves.*
- The roll-up through recipes gives **suggested** allergens per dish. The page shows where the
  suggestion and the declaration differ ("the recipe has sesame; the dish does not say so"). A
  person accepts or dismisses each; nothing changes the declared allergens by itself.
- A change that could alter them (a preferred supplier switched, a product substituted on
  receiving, a recipe line changed) reopens the dish's check and puts it on Today. *Built in phase 8b (migration 317): one
  hook, `allergensChanged()`, where each change is saved (supplier prices, a product's allergens, the usual supplier, a
  supplier on or off, a Substituted delivery line, recipes, links, option rules, an item's energy or units); a check it
  opens or changes is marked with what changed and goes on Today as "Allergen checks to review"; a substitute counts at its
  venue for 14 days, unknown until it is a supplier price with allergens.*
- Why not automatic: the food business is liable for the declaration, and a roll-up is only as
  good as the supplier data under it.
- **Calories**: `menu_items.calories` exists. Energy per 100 g on an item gives a suggested figure
  the same way. Calorie labelling applies to businesses of 250 or more employees in England, and a
  franchise counts the whole network; confirm the detail before relying on it. *Built in phase 8b (migration 318):
  `inv_items.kcal_per_100g` (per 100 ml for an item kept in ml) and `kcal_each`, of the part used; one serving of the
  dish's recipe at each scope, without options, on the same walk (its trace now carries the usable quantity); the highest
  scope is the suggestion; within 10% (at least 10 kcal) agrees; unknown energy is a gap and leaves no suggestion, only
  "at least". Accepted into the menu's draft through the whole menu save (the only route for `menu_items.calories`).*
- *As built (phase 8a): a dish has one declaration on its menu, so the check compares it with the union of the
  suggestions over every scope the dish is sold at (each venue, and each of its links that applies there), and the
  scopes are groups inside one check per dish, not a check per scope. A declared allergen nothing has, and contains
  where only may contain, are said only when every product is known. Accepting writes the dish's allergens through the
  Allergen matrix's own route (one dish, every tag) into the menu's draft, not the whole-tree menu save; a dismissal holds
  while the differences (allergen, kind, levels) are the same. Checks are worked out when the tab or Pepper asks; 8b
  reopens them on changes and adds the Today item.*
- **Labels** for food packed before it is ordered (PPDS): the ingredients list with allergens in
  bold and a use-by from the shelf life, printed through the hub. *Built in wave 11 (migration 415): a guest's label
  prints only when everything on it is known and it agrees with the live menu; a kitchen label for a batch says what isn't
  (`shared/foodLabels.js`). Whether it meets the law is for the operator to confirm.*

## 9. Ordering from stock

- **Order to par takes stock off**: `packsToPar()` receives on hand and what is already on order. *Built in phase 5,
  with a venue setting (up to par once the venue has an approved count, else the par as it is).*
- **Suggested order** per supplier: `forecast usage until the delivery after next + a buffer -
  on hand - on order`, rounded up to packs and minimums by the existing `fitQty()`. *Built in phase 9a
  (`suggestedOrder()` in `shared/forecast.js`, packs by `packsToPar()`); on order counts only what arrives before the
  delivery after next; an item with no usage history is filled up to its par.*
- **Forecast, first version**: the average usage on the same weekday over the last four weeks,
  scaled by booked covers against the usual. It is shown with its working ("Tuesdays use 6.2 kg;
  18% more covers booked"). Weather and local events can join later. *Built in phase 9a: "the usual" is what had been
  booked by the same point before on each of those weekdays (pace), never how those days ended, over the weeks the venue
  was already taking bookings (review fixes, 28 Nov 2026), held between half and twice, no scaling for a venue averaging
  under 4 covers; a weekday never worked out takes the average day.*
- The order form shows on hand, on order and usage beside each line; what was suggested against
  what was ordered is kept, so the suggestion can be judged. *Built in phase 9a: on `supply_order_lines`, with the report
  Suggested orders, which also compares the forecast with what was really used once its days have passed.*

## 10. Where it plugs in

### 10.1 Areas, modules, pages

Two new areas, so two agents can build side by side: **recipes** (recipes, the cost engine, menu
margins, scenarios) and **stock** (counts, areas, waste, transfers, usage, variance, periods).
Purchasing keeps items, suppliers, prices and orders.

| Module | View | Use | Manage |
|---|---|---|---|
| `recipes` | Read recipes and methods (a kitchen's recipe book), no costs | - | Edit recipes, links and option rules |
| `costing` | Costs, margins, engineering, variance in pounds | - | Thresholds, scenarios, push prices |
| `stock` | On hand, counts, waste and transfers, no values | Count, log waste, send and receive transfers | Approve counts, close periods, areas, reasons |

A cost reveals supplier prices, so costs need `costing` View; `seesPurchasingPrices()` stays the
rule for the prices themselves. Each module needs its migration for existing tenants and custom
roles (migration 258 is the pattern).

Pages: **Recipes** (list with coverage, the editor with the live cost and explanation),
**Menu margins** (margins, engineering, scenarios), **Stock** (on hand, counts, waste, transfers,
variance; the Inventory page's Stock tab moves here). On the phone: **Count** and **Waste**.
Settings: thresholds, areas, waste reasons, the count rota, the variance band.

### 10.2 Reports

New subjects, each a work subject where a rule lives in code: recipes, recipe lines, recipe costs
(by venue), dish margins (from `dish_cost_days`: sold, net, theoretical cost, GP), stock moves,
waste, transfers, counts and count lines, usage by day, variance by period. Money needs `costing`.
Starters: margins by menu, dishes over their cost target, waste by reason and by week, variance by
item, theoretical against actual food cost by week, uncosted dishes by sales. Add synonyms (food
cost, GP, plate cost, shrinkage, wastage, stocktake) and re-run the smart builder's budget test.

### 10.3 Today, Home, dashboards

- Today tasks: a count due (from the rota), a count waiting for approval, a transfer to receive,
  variance to review, dishes over their cost target, allergen checks reopened. Set-up gaps for
  Home: no storage areas, top sellers without a recipe, items with no price. *Phase 9b: credit notes still owed 14 days
  after the goods went back to the supplier (Chase the credit note, for Purchasing approval).*
- Dashboard widgets: food cost % actual and theoretical, waste this week by reason, top variance
  items, margin by menu. An Overview tile for stock.
- *As built (phase 6b): the widgets read routes, not report subjects (top variance items is the newest
  stored period; margin by menu is the week's sold margins by menu, from usage from sales); dishes over their
  cost target are one Today card a day per venue for Costing view (live menus at today's standard prices, each
  dish at its worst order type); the set-up gaps are Home suggestions for whoever manages each module. Phase 8b: "Allergen
  checks to review" is a card per venue for whoever can decide them (Recipes manage and Menus manage), of the allergen and
  calorie checks a change opened.*

### 10.4 Pepper

- Read: `dish_cost` (with the explanation), `menu_margins`, `find_recipes`, `recipe`,
  `explain_variance`, `why_cost_changed`, `waste_summary`, `suggested_order` (*built in phase 9a: a supplier's
  suggestion for a venue with the working, by names; it orders nothing*).
- Change: `log_waste` (reversible, with Undo), `count_stock` (extended to areas and units),
  `send_transfer` / `receive_transfer`, `read_recipes` (drafts only), `link_recipes`,
  `save_scenario`. Every change tool gets its Activity words and its place in the registry. *Phase 9b: `start_return`
  (consequential, Purchasing Use: goods from a booked-in delivery back to the supplier; sending and the credit note stay
  on the page).* *As built (phase 7a):
  `menu_engineering` (read) and `save_scenario` (consequential, confirms with the figures at the mix; pushing
  prices and publishing stay on the pages). Phase 7b: `why_cost_changed` (read), a dish's cost now against a day's
  supplier prices on today's recipe, from the price history.*
- Forms through `open_form`: waste, a key-item count, a transfer.
- Rule triggers: a dish over its cost target, a period's variance over the band, waste logged over
  a value. Actions stay the two a rule may run (a notice, an H&S action). *As built (phase 6b):
  `dish_over_target` from an hourly sweep, once per crossing (`cost_target_states`); `variance_over_band`
  when a period is closed over the venue's band or with flagged items; `waste_logged` when waste is logged.
  A cost or a share of sales is left out of a notice for people who can't see it and never goes into an
  H&S action; a rule on costs needs Costing view to make.*
- An evaluation file for purchasing and stock (there is none today). *Built in wave 10 (25 Dec 2026): `api/eval/tasks/stock.mjs`, `purchasing.mjs`, `catalogue.mjs`, `costing.mjs`.*
- *Wave 10 (25 Dec 2026): `stock_counts`, `approve_count`, `adjust_stock`, `change_storage_areas`, `close_stock_period`; `mark_cost_alerts_seen`, `push_scenario_prices`, `accept_allergen_check` (a typed sign-off, in the staff chat only); `supplier_returns`, `send_return`, `record_credit_note`; `fill_suggested_order`. Each card is held to what it showed.*

### 10.5 Copying a venue

`createStore()` learns the new per-venue set-up: storage areas, count lists, venue recipe versions. *As built (wave 6, 23 Dec 2026, migration 403): the purchasing step's copy takes the storage areas and their items, the venue's own key-item lists, its count rota and pars setting, its own recipe links (a revenue stream's when the stream was copied) and a price history row for each venue price.*

## 11. Phases

Estimates are on the scale in `docs/claude/estimates.md` (minutes of agent time, build plus
tests, browser check, docs and one pull request). A first step in a new area is at the full
scale; steps that follow the same day run nearer half.

| Phase | What | Ends with | Estimate |
|---|---|---|---|
| 1 | **Built 27 Nov 2026.** Units and yield on items; recipes and prep recipes; `shared/costing.js`; the Recipes page with live cost, coverage and the explanation; the `recipes` and `costing` modules | A recipe costed at each venue's prices | 80 to 100 |
| 2 | **Built 27 Nov 2026.** Links to dishes with the variation matrix, option rules, meal deals, goods; the Menu margins page with the order type switch and thresholds; report subjects; Pepper's read tools | Every costed dish shows its margin | 80 to 100 |
| 3 | **Built 27 Nov 2026.** Pepper reads recipes (sheet, PDF, photo, text) into drafts; match dishes to recipes; coverage by sales value | Most of a menu costed in a sitting | 50 to 65 |
| 4 | **Built 27 Nov 2026.** 4a: the `stock` module; storage areas; stocktake (drafts, units, approval, key items, phone and scanner); adjustments; `loadStockMoves()`. 4b: waste (reasons in WRAP's kinds, till voids marked wasted, the phone's waste page); transfers in two steps | Stock run from documents | 90 to 110 |
| 5 | **Built 27 Nov 2026.** Usage from sales (till, kiosk, online, imported); on hand with sales taken off; order to par minus stock | Stock on hand that follows trading | 70 to 90 |
| 6 | **Built 27 Nov 2026.** 6a: periods and variance; actual and theoretical food cost; `explain_variance`; variance to review on Today. 6b: the Cash Recon line; widgets and the Overview tile; dishes over target on Today, Home's set-up gaps; rule triggers | A pound figure on the gap, per item and venue | 70 to 90 |
| 7 | **Built 27 Nov 2026.** 7a: engineering from real sales; scenarios; what-if; push prices. 7b: price creep and its rule trigger, cost alerts, `why_cost_changed` | Pricing decisions made in the app | 60 to 80 |
| 8 | **Built 27 Nov 2026.** 8a: allergens on supplier products, the roll-up check, accept and dismiss, the Allergens tab, Pepper and reports. 8b: reopening on changes, its Today item, substitutes, suggested calories | Declared allergens checked against recipes | 50 to 65 |
| 9 | **Built 27 Nov 2026.** 9a: suggested orders from usage and bookings, kept beside what was ordered. 9b: returns and credit notes, the return move on the ledger and variance's returns term | Orders proposed, not just listed | 60 to 80 |
| 10 | Later, not estimated: production of prep batches held as stock, labels, a central kitchen, recipe packs passed from a franchisor to its franchisees, GloriaFood through the mapping tool, remakes with dish ids | | |

Phases 1 to 9: about 610 to 780 minutes. Phases 1 to 3 give costing; 4 to 6 give stock control;
either half is useful alone, and 4 can be built beside 2 and 3 by a second agent.

**Where it stands (27 Nov 2026): phases 1 to 9 are built; phase 10 is left.** Phases 1, 2, 3 and 5 were one pull request
each; phases 4, 6, 7, 8 and 9 were each split into two pull requests, a and b (4a stocktake and the ledger, 4b waste and
transfers; 6a periods and variance, 6b food cost beyond the period; 7a engineering and scenarios, 7b price creep; 8a the
allergen check, 8b reopening on changes and calories; 9a suggested orders, 9b returns and credit notes). What each left
is in `docs/claude/outstanding/` (recipes 69 to 71 and 78 to 81, stock 72 to 82, purchasing 83).

### Phase 1 as built (27 Nov 2026)

- **Migrations** 298 (`inv_items.yield_pct`, `recipe_unit`, `count_unit`; `inv_item_units`), 299 (modules
  `recipes` and `costing`, group Recipes and costing; custom roles get recipes View, and costing View only
  where they already see supplier prices), 300 (`recipes`, `recipe_lines`), 301 (the Recipes menu link,
  after Purchasing).
- **Engine** `shared/costing.js`: `toBase()`, `itemCost()` (standard, last paid, average paid over 90 days),
  `recipeCost()`, `explain()`, `nestingProblem()`, `margin()`. `dishCost()` and `usageOf()` (5.5) wait for
  the links (phases 2 and 5). Loaded once per request by `loadCosting()` in `api/src/services/costingSvc.js`.
- **API** `/api/recipes` (`api/src/routes/recipes.js`), with a preview route the editor uses for the live
  cost before saving; units under `/api/inventory`.
- **Page** `/recipes`: the list (search, kind, coverage chips, cost at a venue on a basis), the editor (lines
  with drag order, details, method and photo, each saved on its own; the cost, each basis side by side, the
  gaps and the explanation). Units and yield in the Inventory page's item drawer.
- **Reports** Recipes, Recipe lines, Recipe costs (a work subject, standard prices, Costing view); starters
  Recipes not fully costed, Recipe cost by venue. **Pepper** `find_recipes`, `recipe` (read only).
- **What the build changed in the plan**: no `venue_id` on recipes (variations instead, 5.3); line units are
  free text with gaps (5.3); the item's `shelf_life_days` waits; the cost subject is by venue at standard
  prices only.

### Phase 2 as built (27 Nov 2026)

- **Migrations** 302 (`recipe_links`, `recipe_option_rules`, `costing_settings`, RLS forced; dish, option and
  section ids plain) and 303 (the Menu margins menu link, after Recipes).
- **The matrix** (the owner's ask): a link is a dish, a recipe, portions and a scope of venue, revenue stream and
  order type, each optional; one per dish and scope; a stream stores its venue. `recipeFor()` picks the closest,
  scored as `taxFor()` scores a tax rule (stream 4, order type 2, venue 1), so the recipe and the VAT of a sale
  agree on precedence. The Recipes page has a Dishes tab and a matrix per dish (rows every venue, each venue and
  its streams; columns any order type, then each; set, inherited or none), a list per venue on a phone.
- **Options** (D3): `recipe_option_rules` for a library option, one dish's exception, or a dish's own option by
  label; add, remove, swap, scale, a recipe of its own, nothing. With no rule: addition and side are gaps,
  modification changes nothing, a group with no type changes nothing unless the option is a priced extra. The
  till's prefixes act on the recipe's lines of the option's item when it has them (No onion), else on what the
  option adds; an option with no rule finds its lines by the words of its name.
- **Engine** `dishCost()`, `dishMargin()`, `menuMargins()`, `costBand()`, `thresholdsFor()` in `shared/costing.js`;
  loaders in `api/src/services/dishCostSvc.js`. A meal deal is its picks' sum, or a range where picks aren't known
  (`typical` waits for phase 5); each end of its cost % range is over what its own picks sell for, extra charges
  included (`dealRange()`), and it is banded at the highest. Goods with a barcode matching a stock item are offered a one-line recipe; services
  need none.
- **Menu margins** (`/menu-margins`, costing View): a menu, venue, stream, order type, live or draft; targets 30 and
  35 by default with a section's own (costing Manage).
- **Linking help**: matches by product code then name (`matchThing()`), goods by barcode, reviewed then saved; a
  duplicated menu copies its links; a daily sweep marks links whose dish is on no menu (draft or live) and deletes
  them after 30 days.
- **Reports** Recipe links and Dish margins (a work), starters Dishes over the target cost % and Dishes with no
  recipe. **Pepper** `dish_cost`, `menu_margins` (read only).
- **What the build changed in the plan**: a dish has one price on a menu at every venue, stream and order type;
  only its VAT changes (`fromPrice()` and `taxFor()`), so the margins page has no price level of its own (5.5, 8.2).
  Links name dish recipes only (a prep recipe goes inside one), and a linked recipe stays a dish recipe. A rule adds one line. "On a menu" counts the draft
  and what is live, so a dish leaving the draft keeps its link until it is published away. Costs on the matrix and
  margins are at standard prices only. The cost targets are a `costing_settings` row per group with section
  overrides in it (no table per section).

### Phase 3 as built (27 Nov 2026)

- **Migration** 304: `recipes.source` (reader, pepper; null for a person's). No new table: nothing is saved until
  the person makes the drafts.
- **The reader** `api/src/services/recipeReadAi.js`, `POST /api/ai/recipes/read` (`routes/recipeRead.js`, Recipes
  manage and Pepper): photos and PDFs as files, Excel and CSV as rows, pasted text; items as `i` refs, prep recipes
  as `r` refs, a prep recipe of the same reading as `n`; refs checked in code, then `matchThing()` by code and name
  (sure, suggested, not found), units by `toBase()`. The review is the Recipes page's Read recipes (lazy), which
  picks an item, adds one to the inventory in place (Purchasing setup manage) and makes the drafts in one go
  (`POST /api/recipes/drafts`, prep recipes first).
- **Drafts** (the decision phase 2 left): `needsCheck()`, a draft with a source, carries the gap "not checked yet"
  until it is made live.
- **From the dish**: Make a recipe for this dish (`POST /api/recipe-links/dishes/:id/recipe`) starts from the
  dish's name, product code and section, links it for every venue, and lists its options for their rules.
- **Typical yields**: `POST /api/ai/recipes/yield` behind the item drawer's Suggest.
- **Coverage by sales**: `salesCoverage()`, `soldState()`, `optionGaps()` in `shared/costing.js`, the share by the
  item mapping's `coverageShare()`; sales read by `services/recipeCoverageSvc.js`; `GET /api/recipes/coverage`; the
  report subject Recipe coverage (a work) and the starter Uncosted dishes by sales.
- **Pepper**: `read_recipes` (drafts only, the card pins the reading), `make_recipe`, `link_recipes` (reversible),
  `recipe_coverage`; the plain form New recipe. Evaluation `api/eval/tasks/recipes.mjs`.
- **What the build changed in the plan**: a draft is costed, marked, not left uncosted (5.6); coverage judges a dish's
  options by what it offers, not by what each sale picked (the picks need phase 5's reading of sales); GloriaFood
  orders are in it since 25 Dec 2026, through their mapping.

### Phase 4a as built (27 Nov 2026)

- **Migrations** 305 (module `stock`, group Stock: View sees stock, Use counts, Manage approves, adjusts and sets up;
  custom roles from their purchasing level: setup Manage manages, ordering Manage counts, any purchasing View sees), 306
  (`stock_areas`, `stock_area_items`, `stock_key_lists`, `stock_key_list_items`, `stock_settings`,
  `stock_venue_settings`, `stock_adjustments`; `stock_counts` gains kind, status, the key list, `areas_done` and who
  and when for each step; `stock_count_lines` gains the area, the entries as typed, `confirmed_zero` and who counted;
  existing counts became approved full counts), 307 (the Stock menu link, after Recipes).
- **The ledger** (6.1): `loadStockMoves()` in `api/src/services/stockSvc.js` over `MOVE_SOURCES` (deliveries, approved
  counts, adjustments; 4b adds waste and transfers there) and `stockOnHand({ moves, at })` in `shared/stock.js`
  (re-exported by `shared/procurement.js`): the last approved count plus every move after it; a move at the count's
  moment is inside it. Cost at the time: a delivery's price paid, else the average paid at the venue over the 90 days
  before the move, else the last price paid (`itemCost()`); values need Costing view.
- **Stocktake** (6.2): areas per venue (drag order, items in shelf order, an item in several); key-item lists for the
  group; counts full (zeros confirmed on submit) or key (the rest left alone), draft, submitted, approved, cancelled, one
  draft per venue; lines one item in one area, several units on a line (standard, the item's own units, its supplier
  packs), saved as typed (the one exception to explicit Save) so two people count two areas at once; the review is
  expected at the count's moment against counted with each difference's value; approval Manage, a second person when the
  group says so; blind counts hide expected for everyone until submitted.
- **Adjustments** (6.4) with a reason, in the item's units, reversed once rather than edited.
- **Pages**: `/stock` (On hand with each item's history, Counts, Adjustments, Settings; places for Waste and Transfers)
  and `/mobile/stock-count`; the Inventory page's Stock tab links there. Today: a count due on the venue's count day,
  a count to approve. Pepper: `count_stock` with areas and units, `stock_moves`, the form New key-item count. Reports:
  Stock on hand (was `purchasing.stock`), Stock moves, Stock counts, Count lines, Stock adjustments; starter Last
  count's differences.
- **What the build changed in the plan**: the count day is one weekday per venue (`stock_venue_settings`), not a rota;
  key-item lists are the group's, not a venue's; a count's moment is when it was started (or given), so a delivery
  booked in while counting counts after it; costs at the time are the average over the window before each move, not a
  weighted average carried through the ledger (the appendix formula waits for a levels table, if one is ever needed);
  approving is on the Stock page, the phone counts and submits; deleting an area keeps its lines in finished counts
  (outside an area) and is refused while a count being taken uses it.

### Phase 4b as built (27 Nov 2026)

- **Migrations** 308 (`waste_reasons` in WRAP's kinds, seeded once a group, `stock_settings.waste_reasons_seeded`;
  `stock_waste` and `stock_waste_items`) and 309 (`stock_transfers` with a running number per group,
  `stock_transfer_lines`). Both RLS forced.
- **Waste** (6.3): an item, a prep batch (a prep recipe) or a menu dish with its matrix scope (venue, revenue stream,
  order type), how much in its units, the group's reason, a note and a photo. A batch or a dish is broken into its items
  **when it is logged** by `itemsOf()` in `shared/stockItems.js`, over `dishCost()`'s lines (one walk: the recipe
  `recipeFor()` picks, the options' rules, a deal's picks, each line's yield), and each item is valued at the average paid
  at the venue then; what the recipe can't say (no recipe, a unit with no size, a draft Pepper read in and nobody
  checked) is kept on the entry in words and shown on the line. Logging is Use; undo on the venue's trading day by whoever
  logged it or Manage; after that day a reversing entry (Manage) dated at the original's moment.
- **Till voids marked wasted** count by themselves: read from `pos_check_lines` (`void_waste`) each time, broken into
  items through the recipe their dish uses there with their own options and picks, listed read only in the waste list,
  the ledger and the report, test till sales left out (D10). A void counts under the group's reason of the same name,
  else as preparation.
- **Transfers** (6.4): sent (Use at the sender; it leaves then), received (Use at the receiver, each line's quantity as
  it arrived), cancelled while sent (the stock comes back then). Each line keeps the sender's average cost when sent.
  What didn't arrive is lost in transit **at the sender, at the moment it was sent** (so a count there in between keeps
  its figure); more arriving than sent is the receiver's gain.
- **Moves**: `waste`, `transfer_out`, `transfer_in`, `lost_in_transit` in `MOVE_KINDS`; logged waste, till voids and
  transfers as sources in `MOVE_SOURCES`; on hand, the ledger, count reviews and the report works take them in.
- **Pages**: the Stock page's Waste tab (log with a preview of what it takes off, the day's list with the voids, undo and
  reverse, the week by reason, kind, item or person) and Transfers tab (send, receive, cancel, history); waste reasons on
  Settings (drag, switch off); `/mobile/stock-waste` on the hub's tiles. Today: a transfer to receive. Pepper:
  `log_waste` (reversible), `waste_summary`, `send_transfer`, `receive_transfer`; forms Log waste and Send stock (one
  item). Reports: Waste and Stock transfers; starters Waste by reason this week, Transfers in transit.
- **What the build changed in the plan**: the item walk is `itemsOf()` in `shared/stockItems.js` over `dishCost()`'s
  lines rather than a `usageOf()` in `shared/costing.js` (`shared/stock.js` can't import the cost engine, and the walk
  is stock's; phase 5's usage calls it); logged waste keeps the items it was broken into then, and a till void keeps
  its items the first time it is read or swept (`stock_void_waste`, migration 310, review fixes), broken in again only
  while its till day is open (D9); "venues per person" is the group's venues and, on a shared device,
  the device's venue: the app had no list of venues per person until 26 Dec 2026 (`docs/VENUE_ACCESS.md`; `docs/claude/outstanding/stock.md` item 73); a
  cancelled transfer comes back when it is cancelled, not as if never sent; the receiver's average paid doesn't take
  in what arrived by transfer (deliveries only).

### Phase 5 as built (27 Nov 2026)

- **Migration** 311: `stock_usage_days` (venue, day, item; quantity, cost per base unit at the day's last sale and where
  it came from, each channel's part, the move's moment), `dish_cost_days` (venue, day, channel, dish, stream, order type;
  units, sales, net, theoretical cost, units uncosted and at typical picks, what was missing), `stock_usage_marks` (each
  day's fingerprint), `stock_usage_venues` (each venue's lease and `dirty_from`), all RLS forced;
  `stock_settings.refunds_return_stock` (off) and `stock_venue_settings.par_mode`.
- **One walk** (5.5): `usageOf()` in `shared/costing.js` reads `dishCost()`'s lines, which now carry what each line is as
  bought, and walks a prep recipe inside on `recipeCost()`'s lines, so cost = the items taken off times their cost per
  base unit by construction; waste's `itemsOf()` is built on it. `typicalPicks()` gives a deal with no picks the dishes
  guests pick most (from the last 30 days, else each step's first), and `dishCost().typical` is their cost (the phase 2
  hook). `matchOptions()` turns an online order's option words into the dish's options.
- **The job** `jobs/stock-usage.js` (every 5 minutes, `services/stockUsageSvc.js`): each venue of a group with recipes,
  claimed with a lease (`FOR UPDATE SKIP LOCKED`); its last 14 trading days (the till's day start, else 04:00) worked out
  again when a day's fingerprint changed (late sales, a re-map), a recipe, link, option rule or setting marked it, or it
  never was; a day replaced whole in one transaction; `isDayClosed()` is phase 6's hook. Sold lines are read once
  (`loadSoldLines()` beside coverage's `loadSold()`, on shared channel fragments). Recompute on the Usage tab (Stock
  manage, up to 31 days).
- **On hand** takes sales off (`SALES_COUNTED`): one move per item per day at the day's last sale, today's up to the last
  run (said on the page); the ledger shows the day with its channel split.
- **Pages**: the Stock page's Usage tab (by item or day, uncosted sold dishes with why and how to fix, left out,
  Recompute); Menu margins' Sold tab (units, net, theoretical cost, GP, cost % by dish and section); the order form's on
  hand, on order and usage over 7 days, pars up to par. Pepper `usage_summary`; reports Usage from sales and Dish sales
  and theoretical cost, starter Theoretical food cost by week; Uncosted dishes by sales reads `dish_cost_days`.
- **What the build changed in the plan**: voids marked wasted are not usage (they are waste since 4b); a day's usage sits at
  its last sale, so a count mid-trading has the day after it (outstanding item 75); the cost is the average paid, else
  the last paid, else the standard price, and the same figure prices both tables so theoretical food cost adds up across
  them; GloriaFood orders are listed as sold without a recipe; a recipe change marks every venue (a venue link only its
  venue); the order form counts every placed order not received as on order, and pars stay "the par as it is" until a
  venue's first approved count unless the venue says otherwise.

### Phase 6a as built (27 Nov 2026)

- **Migration** 312: `stock_periods` (venue, opening and closing count, their moments, open | closed, the trading days it
  holds once closed, frozen `figures`, who closed and reopened it, the reopen note, a history), `stock_variance_reviews`
  (the reviewed flag per item), `stock_usage_late` and its items (late sales on a closed day), the band on
  `stock_settings` (`variance_band_pct` 1, `variance_item_pct` 3, `variance_item_pounds` 50) and `dish_cost_days.item_type`;
  all RLS forced. The migration made periods between the approved full counts already taken.
- **Periods**: made when a full count is approved (`periodsForCount()` in `services/stockVarianceSvc.js`; a count dated
  back splits an open period, and makes none inside a closed one); the period since the latest full count runs to now and
  isn't stored. Closing (Stock manage) freezes the figures and the days the period holds (each day whose last sale is
  inside it, and the days wholly inside it); reopening (Stock manage, a note) works those days out again with their late
  sales and is refused while a later period at the venue is closed.
- **Closed days (D9)**: `isDayClosed(venueId, day, ranges)` answers from the venue's closed periods, read once per run. A
  closed day whose sales changed is never worked out again: `keepLateUsage()` keeps the day as worked out now less what
  was kept, landing in the first open period after it (else the running one, given to the next period when its full
  count is approved), on the ledger at the day's last sale (so on hand after the closing count is unchanged) and marked.
- **The rule** `shared/variance.js` (rule 12): `itemVariance()`, `periodVariance()` (ranked by pounds of unexplained
  loss, share of food sales, the totals, food cost, the band), `itemFlag()`, `keyIntervals()` (an item between each pair
  of its counts: key items give daily figures when counted daily), `isFoodSale()`, `explainVariance()`; `costShare()` in
  `shared/costing.js` is where pounds meet pence. A property test checks actual = theoretical + variance and variance =
  waste - adjusted + unexplained over generated data, and that unexplained is the closing count against the ledger.
- **Placement**: theoretical is each trading day's usage move at its last sale, as on hand places it, and net food sales
  are the days whose last sale is in the period; a count mid-trading has the whole day after it (outstanding item 75).
- **Pages**: the Stock page's Variance tab (periods, items with their evidence, between counts and reviewed; food cost
  actual and theoretical; By venue; Key items; close and reopen) and the Variance band on Settings. Today: variance to
  review (a closed period with flagged items not reviewed, Stock manage). Pepper: `variance_summary`, `explain_variance`
  (read). Reports: Stock variance by period, Food cost by period, Stock periods; starters Variance by item, Theoretical
  against actual food cost by week. Pounds need Costing view; sales (net food sales, food cost %, share) till reports too.
- **What the build changed in the plan**: adjustments are explained (8.1); food is food and drink (the catalogue's type
  can't split them, revenue streams say where, not what); late sales sit on the ledger at their day and count in the
  period they landed in; Pepper doesn't close or reopen periods (a manager's step on the page, with a note); a period
  can't be reopened while a later one is closed. 6b adds the Cash Recon line, the widgets, the other Today items and the
  rule triggers on top.

### Phase 6b as built (27 Nov 2026)

- **Migration** 313: `cost_target_states` (the dishes over their cost target at each venue as the hourly sweep last
  found them; plain dish ids; RLS forced), and the rule triggers, dashboard widgets and Overview tile added to their CHECKs.
- **The rule** `shared/foodCost.js` (rule 12, on top of `shared/variance.js` and `shared/costing.js`):
  `daysFoodCost()` (theoretical food cost of trading days from `dish_cost_days`, food by `isFoodSale()`),
  `weekFoodCost()` (the week's line: actual only from a stock period's complete food cost, the covering one or the latest
  closed one, with the words), `overTarget()` (one per dish at its worst order type from `menuMargins()` rows),
  `targetCrossings()`, `marginsByMenu()` (`soldMargins()` per menu), `overviewWords()`, `varianceEvent()`.
- **Cash Recon** (8.1): the week view's Food cost card (`components/stock/FoodCostWeek.jsx`, lazy in `pages/CashRecon.jsx`; taken off Cash Recon on 28 Nov 2026 at the owner's request, so Cash Recon shows the cash only and the week's food cost is the dashboards' Food cost widget),
  `GET /api/stock/venues/:id/food-cost/week` (`routes/stockFoodCost.js`, `services/stockFoodCostSvc.js` `weekFigures()`):
  a stored period covers a week when its trading days (frozen, or `periodDays()`) hold all seven. Costing view and till
  reports view.
- **Dashboards** (10.3): `stock_food_cost`, `stock_waste_week`, `stock_variance_items`, `stock_menu_margins` in a Stock and
  costing group (`components/stock/widgetTypes.js`, bodies lazy in `widgets.jsx`), on the waste summary, the variance route's
  `period=latest` and `GET /venues/:id/margins-by-menu`; the Overview tile `stock_status` (`GET /api/stock/overview`).
- **Today and Home** (10.3): a `costing` source (`dishes_over_target`, from `GET /venues/:id/cost-targets`), and the
  stock and costing set-up gaps (no storage areas, best sellers with no recipe, items in recipes with no price) read from
  `GET /venues/:id/setup-gaps` for whoever manages Stock, Recipes or Purchasing setup (review fixes: each only to whoever
  manages its module, whatever their Stock level).
- **Rule triggers** (10.4): `dish_over_target` (the job `jobs/cost-targets.js`, hourly, `sweepCostTargets()`; a rule with
  its own % tells as the dish passes it, a rise within the band included),
  `variance_over_band` (closing a period), `waste_logged` (logging waste) in `shared/rules.js`; `money_needs` keeps costs
  and shares of sales out of notices for people without those views (`ctx.moneyNeeds`), `ruleProblem()` keeps them out of
  H&S actions, `ruleNeeds()` is what the person making the rule must view; make_rule's prompt reads the triggers.
- **What the build changed in the plan**: a week has no actual of its own (8.1); no report subjects or starters were needed
  (the widgets read routes); a dish over its cost target is judged at today's standard prices at its worst order type and
  tells once per crossing, which is the hook phase 7's price creep can use; the variance trigger fires on closing a period,
  not when its closing count is approved (the figures are final then); till voids marked wasted don't fire the waste
  trigger. Limits: `docs/claude/outstanding/stock.md` item 77.

### Wave 7 as built: usage, variance and food cost (23 Dec 2026)

- **Migration** 405: a day's sold lines on its mark, late dishes, the menu and food or drink on `dish_cost_days`, usage by
  kind, `costing_settings.drink_sections`, voids told to the rules.
- **8.1's food cost %** is food alone; drinks have a cost % of their own and retail goods are in neither. A dish is a drink
  by its menu section (`shared/drinks.js`; the group ticks sections on Menu margins); an item's cost is shared by the
  dishes that used it.
- **A week between counts** has an estimate, never called counted: theoretical, plus waste, plus the losses the counts
  found spread over the days between them, with what it rests on (a stock period, key-item counts, the running period).
- **Late sales** are the late lines alone, in the day's dish figures and in the next period's food cost. A count taken in the
  middle of trading splits the day's net sales as it splits its usage.
- Limits: `docs/claude/outstanding/stock.md` item 537.

### Phase 7a as built (27 Nov 2026)

- **Migration** 314: `cost_scenarios` (a menu at a venue, revenue stream and order type, the days of its mix, changes in order
  as jsonb with plain section and dish ids, who saved and pushed it and when; RLS forced).
- **Engineering** (8.2): `shared/engineering.js` `engineer()` by Kasavana and Smith (popular at 70% of an equal share of the
  section's units, profitable at the section's GP per unit sold, weighted by units; stars, plough-horses, puzzles, dogs, a
  suggestion each), read by `services/menuEngineeringSvc.js` `engineeringFor()`; `GET /api/menu-margins/engineering` (Costing
  view; GP, net, cost % and the classes with till reports view too); Menu margins' Engineering tab with a four-box SVG chart per
  section and the table.
- **Scenarios**: `shared/scenarios.js` (`changedPrice()` also rounds Pepper's `change_prices`, `applyPrices()`,
  `scenarioFigures()`, `pushPrices()`), `dealTypical()` in `shared/costing.js`; `/api/cost-scenarios` (preview, save whole, copy,
  delete; Costing view to look, Manage to save); the Scenarios tab (builder with drag order, the figures at the mix, dish by dish
  before and after, Export CSV).
- **Push prices**: a preview of every price on the draft (with where the menu is sold and what the draft holds that isn't live),
  then the push through `GET` / `PATCH /api/menus/:id` as the person with `menuSaveBody()`, only what the preview showed (a stamp);
  Costing manage and Menus manage; never publishes.
- **Pepper** `menu_engineering`, `save_scenario`; **reports** Menu engineering (a work), Cost scenarios, starter Menu engineering
  this month, synonyms (menu engineering, stars and dogs, plough horse, puzzle, scenario, what if).
- **What the build changed in the plan**: a dish's price has one place, its menu's dish, so "the scope the price lives at" is that
  dish (its own sizes as its own prices), never a venue, stream or order type price, which don't exist; a meal deal counts in its own
  section when rung up as a deal (an automatic deal found among separate dishes is a discount over them); a scenario's "before" is the menu's draft (what a push changes); the report subject has no venue (a section is judged
  across the venues together). Limits: `docs/claude/outstanding/recipes.md` item 78.

### Phase 7b as built (27 Nov 2026)

- **Migration** 315: `cost_alerts` (a dish at a venue a supplier price change took over its cost target or limit: its worst
  order type, cost % before and after, the % crossed, the cause in words and the moves as jsonb, the source, the order for an
  invoice, who changed it, the venue's day, who marked it seen; plain dish ids; RLS forced) and `inv_price_history.pack_base_qty`
  (the history kept the pack price only, so a cost per base unit couldn't be read back after a pack change: each row now keeps
  its pack, a pack change is a row of its own, the latest company row of each price was backfilled).
- **The rule** `shared/priceCreep.js` (rule 12): `pricesAt()` (prices and packs at a moment from the history), `dishesUsing()`
  (the index from items to recipes, through prep recipes, to the dishes linked), `dealsHolding()`, `itemMoves()`, `dishMoves()`
  (on `usageOf()`, so the change in a dish's cost is the sum of its items' moves; a meal deal at the picks that give its
  highest cost %, the ones it crossed at, `bandedPicks()` in `shared/costing.js`), `priceCrossings()` (`overTarget()` and
  `targetCrossings()` of `shared/foodCost.js`, the sweep's own rule), `crossingMoves()` (rises named first), `causeWords()`,
  `alertSummary()`.
- **The hook** `priceChanged()` in `services/priceCreepSvc.js`, in the price change's transaction (a savepoint: a failure never
  stops the price), from purchasing's `routes/inventory.js` and `routes/purchasing.js`; "before" is the history strictly before
  the transaction's `now()`. Stock's `keepCrossings()` (under `lockCostTargets()`) is now the one writer of
  `cost_target_states`, called by the sweep and the hook; the hook's rule events go out once the change is answered
  (`firesCostAlerts()`).
- **Pages**: Menu margins' banner across every tab ("4 dishes crossed 35% since 1 Dec: Chicken thighs up 12%") and the list of
  the last 90 days (`components/recipes/CostAlerts.jsx`), Mark as seen (Costing manage). Today's dishes over target card adds
  the unseen alerts' words, opens them, and comes back for a new one (its key). `/api/cost-alerts` (list, summary, seen, why).
- **Pepper** `why_cost_changed` (read); **reports** Cost alerts (`recipes.cost_alerts`), starter Dishes that crossed the cost
  limit (month to date), synonyms price rise, cost creep, price creep, cost alert; the Supplier price changes subject shows the
  pack size.
- **What the build changed in the plan**: price creep had no price history with packs to read "before" from, so migration 315
  added the pack; a cost alert is a crossing caused by a price change, while the sweep (which can't say why) makes none; a meal
  deal holding a dish crosses on its own; the Today item is the existing card extended; the starter is month to date (a
  report's last days end yesterday, and alerts are today's). Limits: `docs/claude/outstanding/recipes.md` item 79.

### Phase 8a as built (27 Nov 2026)

- **Migration** 316: `inv_quotes.allergens_contains`, `allergens_may_contain` (text[] of the 14 standard keys),
  `allergens_checked_at` (null = unknown), `allergens_checked_by`, `allergens_source` (purchasing's table); `allergen_checks`
  (one per menu dish, plain dish and menu ids, status open | accepted | dismissed, the differences and their fingerprint, the
  suggestion, the declaration, the scope groups with evidence, the gaps, who decided, when and why, the history; RLS forced).
- **The product** (8.3): `PUT /api/inventory/quotes/:id/allergens` (whole; Purchasing setup manage), shown on each supplier
  price's row and edited in a lazy modal on the Inventory page. The spec sheet reader `services/allergenReadAi.js`,
  `POST /api/ai/allergens/read` (one `askForJson()` call, the names as data, no ids; photos and PDFs; nothing saved, the
  file not kept).
- **The rule** `shared/allergenCheck.js` (rule 12): `dishItems()` on `usageOf()`'s walk with a trace (no fourth walk: the
  recipe `recipeFor()` picks, its prep recipes, each offered option's rule that adds, swaps in or is a recipe, every line
  whatever its quantity), each item at `chooseQuote()`'s product at the scope's venue; `dishScopes()`, `scopeSuggestion()`,
  `recipeSuggestion()`, `declaredOf()`, `dishCheck()` (missing, may contain missing, weaker; and, only when every product
  is known, declared but in nothing and contains where only may contain), `fingerprint()`, `nextCheck()`,
  `acceptedLevels()`. Gaps: no recipe, an empty recipe, a draft Pepper read in, an option with no rule that adds, an item
  with no product, a product with no allergens.
- **The check** `services/allergenCheckSvc.js`, `/api/allergen-checks` (Recipes view to read; Recipes manage and Menus
  manage to decide): worked out and kept on each read; accept GETs and PUTs the menus area's `/api/menus/:id/allergens` as
  the person (the draft only, publishing apart); dismiss needs a note; a dismissal holds while the differences are the same;
  a recipe's own suggestion per venue. The nightly links sweep deletes checks of dishes on no menu.
- **Pages**: the Recipes page's Allergens tab (`components/recipes/Allergens.jsx`, lazy; open first, by venue, the evidence,
  the unknowns, accept the ticked differences after an inline confirm, dismiss, open again, the decisions; the liability note)
  and the recipe editor's Suggested allergens.
- **Pepper**: `allergen_check` (read, Recipes view; never a guest's answer: `find_dishes` still reads the live declaration)
  and `read_product_allergens` (consequential: the card pins the reading). **Reports**: subject Allergen checks, the
  allergen fields on Supplier prices, starters Dishes with allergen differences and Items with unknown allergens; synonyms
  allergen, may contain, sesame, gluten, nuts.
- **What the build changed in the plan**: one check per dish over every scope it is sold at, not one per dish and scope
  (the declaration is the dish's, so a check per scope would call an allergen only another venue's product has "not in the
  recipe"); accepting goes through the Allergen matrix's route, not the whole-menu save (the menus area's rule for writing
  dish tags); unknown products hold back "declared but in nothing". Limits: `docs/claude/outstanding/recipes.md` item 80.

### Phase 8b as built (27 Nov 2026)

- **Migrations** 317 (`allergen_checks.venue_ids`, `changed_at`, `change`) and 318 (`inv_items.kcal_per_100g`, `kcal_each`,
  `kcal_source`; `calorie_checks`, one per menu dish like `allergen_checks`, plain ids, RLS forced).
- **The hook** `allergensChanged(tx, req, change)` in `services/allergenCheckSvc.js`, in a savepoint in the change's
  transaction, called from purchasing's `routes/inventory.js` (quotes added, edited, deleted, venue prices, allergens, the usual
  supplier, the price update, the import, an item's energy and units), `routes/suppliers.js` (on or off), `routes/purchasing.js`
  (`receiveInto()` with a Substituted line, the price list) and this area's recipe, link and option rule routes. The dishes are
  `dishesToCheck()`: price creep's `dishesUsing()` (now also from changed recipes) and the option rules that bring the items in.
  `storeChecks()` / `storeCalorieChecks()` mark what they open or change; a decision clears the mark; `GET
  /api/allergen-checks/summary` feeds the shell's Today source. Price creep isn't called on a usual supplier switch.
- **Substitutes**: the latest received line of an item at a venue in the last 14 days, when Substituted, counts beside the
  chosen product (`loadSubstitutes()`, `substituteKnown()`: known once the line points at a supplier price with the invoice's
  code, as the price list's Add leaves it; else a gap).
- **Calories** (`shared/calorieCheck.js`): the cost walk's trace carries each line's usable quantity; one serving per scope,
  the highest suggested, 10% tolerance, kinds missing, differs and under; accept through GET and PATCH `/api/menus/:id` with
  `menuSaveBody()`, dismiss with a note (holds within the tolerance of the figure dismissed), reopen. The Allergens tab's
  Calories card and Changed and Calories filters, the recipe editor's Suggested calories with its dishes, the item drawer's
  energy. Reports: Calorie checks, What changed on Allergen checks, energy on Inventory items, starters Dishes with calorie
  differences and Items with no energy figure.
- **What the build changed in the plan**: the substitute needed a rule of its own (what came is known only through the
  delivery line's supplier price, so until then it is a gap at that venue, for 14 days); a check is marked only when a change
  opens or changes it, so Today shows what changes opened, not every open check; calories are one serving without options and
  the dish's highest scope, since a dish declares one figure; energy is on the item (not the supplier product, unlike
  allergens), of the part used; `menu_items.calories` has no route of its own, so accepting saves the whole menu with every
  field, as Push prices does. Limits: `docs/claude/outstanding/recipes.md` item 81.

### Phase 9a as built (27 Nov 2026)

- **Migrations** 319 (`stock_settings.buffer_pct`, 10 by default, 0 to 200) and 320 (the suggestion kept on
  `supply_order_lines`: `suggested_qty`, `suggested_base`, `suggestion_quote_id`, `suggestion_basis`, `forecast_base`,
  `window_from`, `window_to`, `suggestion` (the working), `suggested_at`, `suggested_by`; the table's RLS as before).
- **The rule** `shared/forecast.js` (rule 12): `forecastUsage()` over the 28 trading days before today the usage job worked
  out (`stock_usage_marks`; on a worked-out day an item with no row used none), each window day's weekday average scaled by
  `coversFactor()`; `bookedCovers()` compares covers booked now with what had been booked by the same point before on the four
  same weekdays (those since the venue's first booking); today counts what is left after what sales took so far; `suggestedOrder()` targets the forecast plus the buffer
  (or the par with no history), less on hand (none when never counted) and on order, in packs by `packsToPar()`; every figure
  with its words. Read by `services/stockForecastSvc.js` `suggestFor()` (history, bookings by trading day, on hand,
  `onOrderBefore()`, the buffer).
- **Where it shows**: `GET /api/stock/venues/:id/suggested-order` (Stock view and a purchasing view: what the supplier sells
  the venue that it orders or sales used) and the buffer on the Stock page's Settings (`PUT /api/stock/forecast-settings`);
  the order form's **Suggest** (`POST /api/purchasing/orders/:id/suggest`: one supplier's lines, kept on each, the quantities
  marked on the form until OK as Pepper's are, the order held while any waits, Put back, a Suggest per supplier group, the kept
  suggestion with Use after a reload); Pepper `suggested_order` (read); the report subject Suggested orders (suggested against
  ordered, and what was really used against the forecast once its days have passed) and the starter How good are the
  suggested orders.
- **What the build changed in the plan**: "the usual" covers are those booked by the same point before (pace), since a future
  day's bookings are never complete; on order for a suggestion is what arrives before the delivery after next, not every
  placed order (up to par is unchanged); an item sales never used (no recipe, cleaning stock) falls back to its par, and with
  no par it isn't suggested; the suggestion is kept on the restaurant order's line (the latest one), not in a table of its own;
  phase 9 is split in two, returns and credit notes (9b, built the same day). Limits: `docs/claude/outstanding/stock.md` item 82.

### Wave 8 as built: ordering from suppliers (23 Dec 2026)

- **Migration** 407 (first part): suggestions in a table of their own, `supply_order_suggestions`, every one kept (320's
  columns moved there); suppliers' closed days and bank holidays; who agreed a delivery day.
- **The forecast** follows the sales forecast (`usageAtSales()`, the forecast area's `salesOutlookFor()`), later weeks count
  for more, closed days are no history, waste and transfers out are added. Covers scale a day only without a figure.
- **On its way** (`loadIncoming()`, once `onOrderBefore()`) counts orders and transfers in that arrive in time, for Suggest
  and up to par alike.
- **Second part, migration 408**: order emails in the background (`purchase_order_emails`, claimed once so never sent
  twice), placing without approval up to the group's value, notices to approvers and the person who asked, part of an order to
  another supplier, files without prices for those who don't see them, what was sent kept (`sent_details`).
- Limits: `docs/claude/outstanding/stock.md` item 538, `purchasing.md` items 539 and 540.

### Phase 9b as built (27 Nov 2026)

- **Migration** 321 (`purchase_returns`: the group's running number RT-00012, the venue, the delivery `po_id`, the supplier,
  status open | sent | credited | refused | cancelled, a note for the supplier, `returned_at`, the credit expected and its VAT,
  who sent it how and when, the credit note's number, date and amount, refused and cancelled with notes, the history;
  `purchase_return_lines`: the delivery line, the item and the supplier's copy of the product, the line's own pack, packs and
  base units, the price and VAT paid, the credit expected, the reason and a note; both RLS forced). Purchasing's area.
- **The rule** `shared/returns.js` (rule 12): what can go back (`returnableLines()`: what arrived less what returns not
  cancelled took), a damaged line filled in (`returnPrefill()`; a substituted one as the wrong item), the checks
  (`returnLinesProblem()`, `returnedAtProblem()`: now or up to 14 days back, never before the delivery was booked in), the
  credit (`returnTotals()` on `lineAmounts()`, the price paid: the invoice's, else the price ordered at), what may be done
  (`returnActions()`), owed and overdue (`creditOverdue()`, 14 days).
- **The API** `routes/purchaseReturns.js` (`/api/purchasing`): a delivery's returns and what can go back, start (Purchasing
  Use, or approval), the list (owed, overdue, `at`), one, the file (PDF through `pdfDoc.js`, HTML), email (after the
  transaction), mark sent, the credit note (its amount only from someone who sees prices), refused, cancel;
  `services/purchaseReturnsSvc.js`. Correct the delivery can't book in fewer than went back. The `purchasing` module gains a
  **Use** level (starting returns); sending, the credit note and refused are Purchasing approval's.
- **The ledger** (the stock area): a `return` move source (`returnMoves`, `MOVE_KINDS.return`, valued at the price paid and
  marked `paid` like a delivery), `returned_since` on hand, and variance's returns term (`itemVariance()`) read from the same
  moves, with its evidence; stock moves and variance reports carry it.
- **Pages**: a booked-in delivery's Returns card (a damaged line's Return it, Return items), the return's sheet (email, mark
  sent, the credit note, refused, cancel, PDF, print), and the Purchasing page's Returns tab (credits owed first, those
  waiting 14 days marked; `?tab=returns&return=`), all in `components/purchasing/returns.jsx` (lazy); on the phone too.
- **Pepper** `start_return` (consequential, needs Use: the delivery by number or the supplier's latest, the lines by name or
  code, the damaged lines when none are named; refs, never ids). **Today**: Chase the credit note, for Purchasing approval,
  14 days after the goods went back; orders to send and deliveries to book in keep needing Purchasing manage
  (`taskLevel()`). **Reports**: Returns to suppliers, Return lines, the starter Credits still owed; synonyms return, credit
  note, credit, refund from supplier.
- **What the build changed in the plan**: a return is against one delivery's lines, so what goes back is limited to what
  arrived (a shortage has nothing to return: its credit stays the delivery note); the stock goes out when the return is made,
  not when it is credited, and a cancelled return moves nothing while a refused one stays out (the goods went); the credit
  is before VAT and doesn't feed the average or last paid price; "Purchasing Use" meant giving the purchasing module a Use
  level, which needed Today's purchasing tasks to keep Manage. Limits: `docs/claude/outstanding/purchasing.md` item 83.

## 12. Decisions for the owner

| | Decision | Recommended |
|---|---|---|
| D1 | Which cost a recipe uses | The preferred supplier's price at the venue (what `chooseQuote()` picks), with last paid shown beside it. Stock value and variance at the average paid. |
| D2 | Recipes per group or per venue | One recipe for the group; a venue can have its own version where it really differs. Built in phase 1 as variations (`variant_of`); which one a dish uses per venue, revenue stream and order type comes with the links in phase 2. |
| D3 | How options change a recipe | Rules on the library option (add, remove, swap, scale, own recipe), with a per-dish exception. |
| D4 | Stock per storage area or per venue | Per venue. Areas order the count sheet only. |
| D5 | Prep batches (sauces, marinades) as stock | Not at first: a counted batch is turned into its ingredients by the recipe. Held as stock with production in phase 10. *Built in wave 11 (migration 414): the group picks which; from then on a dish takes the batch.* |
| D6 | Allergens from recipes | A check and a suggestion a person accepts, never an automatic declaration. |
| D7 | Who sees costs | A `costing` module apart from `recipes`, so a kitchen can read methods without seeing margins. |
| D8 | Currencies | Each venue's own; no exchange rates or base currency. |
| D9 | History when a recipe changes | Open days are recomputed; closed periods never change. |
| D10 | Test till sales | Left out of stock usage. |
| D11 | Counting | Use to count, Manage to approve; a second person required only if the group switches it on. |
| D12 | Where to start | Phases 1 to 3 first (costing shows value in a day), then 4 to 6. |

## 13. Risks and what is not solved

- **Upkeep.** The usual way these modules die is recipes going stale and counts being skipped.
  The design answers with reading recipes in, coverage by value, key-item counts and Today tasks;
  it still needs someone at each group who owns it.
- **Units.** Every costing failure in other products traces to a missing conversion. The engine
  names the gap; it cannot fill it.
- **Options by label.** Online orders and a dish's own options are matched by label; renaming one
  breaks the match until its rule is repointed. The usage job reports what it could not match.
- **Deals from other tills** are costed at typical picks, not actual.
- **GloriaFood** dishes nobody has mapped take nothing off; variance for a venue with much of that
  trade reads high until they are mapped, and says why.
- **Costs meet pence in one place.** Purchasing is in pounds, the till in pence; a second place
  that mixes them would be a bug waiting.
- **The menu save.** Anything pointing at a dish must survive it. The links are plain ids; a test
  saves a menu and checks every link, rule and usage figure is unchanged.
- **Calories and labelling law** were not confirmed from the legislation in this research. *Phase 8b's Help says who it
  applies to (250 or more employees in England, a franchise counting its whole network) and to confirm the detail.*
- **The research** read search extracts, not vendors' full documentation; figures marked
  unverified in the briefing are rules of thumb.

## 14. Tests

- `shared/test/costing.test.mjs`: yields (the 1 / yield rule), conversions refused by name,
  nesting and the cycle refusal, coverage, option rules with each prefix, a deal's parts, margin
  at two VAT rates, and that `usageOf()` and `dishCost()` agree (cost = sum of usage x item cost).
- Stock: `stockOnHand()` with every kind of move; a count approved, replaced, and a delivery
  corrected after it; a transfer in each state; waste from a void.
- Usage: one day's sales from each channel giving the expected quantities; a late sale recomputes
  an open day and leaves a closed period alone; a recipe change does the same.
- Variance: opening + received - closing equals theoretical + waste + variance for every item
  (a property check over generated data).
- A menu saved, duplicated and published keeps every link and rule.
- Cross-tenant: every new table has its fixture and its report decision (rule 28).
- The live Pepper check for the recipe reader before its pull request (the lesson of 24 Nov 2026).

## Appendix: formulas in one place

```
pack to base          pack_base_qty = pack_count x pack_qty x unit factor
cost per base unit    price per pack / pack_base_qty
usable cost           cost per base unit / (yield % / 100)
recipe line           toBase(qty, unit) / (yield % / 100) x cost per base unit
prep recipe unit      sum of lines / (yield_qty x (1 - loss % / 100))
dish portion          sum of lines / portions
net price             gross - round(gross x rate / (100 + rate))
gross profit          net price - cost
cost %                cost / net price
weighted average      (on hand x average + received x price paid) / (on hand + received)
on hand               last count + received + transfers in - transfers out - returns - waste - usage +/- adjustments
actual usage          opening + received + transfers in - transfers out - returns - closing
variance              actual usage - theoretical usage ;  unexplained = variance - logged waste
popular (K-S)         units share >= 0.7 / number of dishes in the section
profitable (K-S)      GP per unit >= section GP / section units
suggested order       forecast usage over cover days + buffer - on hand - on order, up to whole packs
```
