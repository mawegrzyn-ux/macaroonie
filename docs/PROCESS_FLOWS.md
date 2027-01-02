# Process flows: how the restaurant works, from the supplier's van to the guest going home (a plan)

Written 31 Dec 2026. **Steps 1 (12.1), 2 (12.4), 3 (12.5), 7 and 8 are built (1 and 2 Jan 2027). The rest is a plan, and no step starts without the owner's word.**
It was made from ten readings of the code by area, five pieces of research and three hard reviews, and then
changed after a real kitchen's documents were put on it, outside this repository; section 15 says how far to trust it. The pictures and mock-ups are in `docs/mockups/process-flows/` and on a private page
of the owner's, "Process flows plan". The research is in `docs/process-flows-research/`.

Examples are of a made-up restaurant, Lantern Street. Its figures are made up too: never use them as food safety advice.

## 0. Decisions

On 1 Jan 2027 the owner asked for step 1: "Build step 1, but i want this processes and flows to be configurable by users, UI or pepper". Taken as yes to the seven
recommendations, with one thing added that holds for every later step too: **whatever a process holds can be made and changed by people on the page and by asking Pepper.**
The owner has not gone through the seven one by one, so the one a step leans on is asked again before that step.

| # | Question | Recommended | Answer, 1 Jan 2027 |
|---|---|---|---|
| 1 | What is it for: a map that drives the kitchen, or the process book staff read and train by? | Both, from one description. The book first, the prep list soon after | As recommended |
| 2 | Over the kitchen flow, making the kitchen flow, or steps in recipes only (section 5)? | Over it | As recommended |
| 3 | Who may change what? | Head office writes the standard. Safety limits, cooking times, how long things keep and allergy steps are locked. A venue sets its own amounts and equipment and asks for the rest | As recommended; ask again at step 5 |
| 4 | Opening and closing: processes, or the checklists there are? | Processes replace checklists at step 12, and today's lists are moved over. Until then a process only points at a checklist. Many lines of such lists are another job ("filter the fryers"), and that job can then tick them | As recommended; ask again at step 12 |
| 5 | May a printed label count as a record of one tray or tub with a date? | Yes. Stock on hand stays per venue (decision D4 in `docs/INVENTORY.md`). Without it the prep list (step 8) only knows what someone counts by hand | As recommended; taken so at step 7 without asking again, in the owner's four hours of 1 Jan 2027 (outstanding stock 925) |
| 6 | May the pages and pictures of a brand's own manual be put into Macaroonie? | Own words and figures first. Ask the brand before its pages go in. Nobody here can judge the agreement | As recommended |
| 7 | What is it called? | "How we work" in the menu, "process" for one of them. "Flow" already means kitchen flows and order flows | As recommended |

Two facts still to ask: do the group's recipes have ingredients and typed methods in Macaroonie yet, and
which venue would try it first?

## 1. The owner's words

31 Dec 2026: "I need process flow builder documentation that ties in with kds flows, table booking, allowing me to
map journey of each ingredient, each recipe and each menu item in logical way from order, purchase, sales, through
prep in relevant section, to order on till, kiosk, at a table, ticket in kitchen, dish prep, dish out to table,
payment at table, to customer out of door. [...] This flows need to tie in into kds flows/stations, and ultimately
drive live restaurant." (Typing slips put right.)

## 2. In short

- **A process says how one thing is done**: a dish, a prep recipe, an ingredient, a part of the guest's visit. It is a list of
  steps, each at a station, with a time, what to check and what to do when it goes wrong.
- **The journeys are one web.** They join where one hands over to another: an order starts a dish, a dish takes a prep and an
  ingredient. Those joins are the order and the recipe's own lines. Nobody draws them.
- **People write a list; Macaroonie draws the picture.** No boxes to wire together.
- **Most of a kitchen manual is charts, not flows.** One way of working, many products, a few figures each: typed in a grid. A row can also be
  what the guest chose: one way to glaze, five glazes.
- **A dish doesn't always start with its ticket.** Half of it may be made ahead and held, and finished to order. The process knows both halves, and the long way for when
  nothing is ready.
- **It lies over the kitchen flow.** The kitchen flow stays the only thing that sends tickets anywhere. The process adds what
  happens inside each station, before the ticket and after the pass.
- **What a venue would use every day is today's prep and thaw list** with a label button. A plain prep list, like the paper one, needs only the group's stations (step 1) and someone who counts what is there. Thawing, dates and looking a day ahead need the labels (step 7).
- **A planned time never replaces a measured one.** It fills the gap until there is one. A time nobody knows stays empty, and the sum says "at least".
- **The first step is small**: the steps of a recipe, on one page, with the group's stations.

```mermaid
flowchart LR
  subgraph Guest
    B[Books] --> A[Arrives] --> S[Sits down] --> O[Orders]
    E[Eats] --> P[Pays] --> L[Leaves, table reset]
  end
  subgraph Dish["Dish: crispy fish burger"]
    T[Ticket] --> F[Fry the fish] --> U[Build] --> C[Pass] --> V[Served]
    T --> N[Toast the bun] --> U
  end
  subgraph Ingredient["Ingredient: frozen fish"]
    I1[Ordered] --> I2[Delivered, checked] --> I3[Put away] --> I4[Taken out]
  end
  subgraph Prep["Prep recipe: lemon mayo"]
    M1[Batch made] --> M2[Labelled] --> M3[Kept cold]
  end
  O ==> T
  V ==> E
  I4 ==> F
  M3 ==> U
```

## 3. What there is today

### 3.1 The facts the plan rests on

Each was read in the code and then checked again by another reader.

1. **A kitchen station is a `kds_stations` row of one venue.** A dish's way is decided when it is sent and kept on it
   (`item.route`); a Splitter on the way settles it once more. Nothing in the kitchen knows a recipe, a piece of equipment, a
   holding time or a step inside a station.
2. **A set prep time always beats a learned one** (`usedPrepSecs()`, `shared/pos/kitchen.js`).
3. **A recipe's method is one free text field**, not versioned. A recipe save deletes all its lines and inserts them again with new
   ids (`writeLines()`, `api/src/routes/recipes.js`), so nothing may point at a line.
4. **A dish id lives in one menu.** The same dish on two menus is two ids. `recipeFor()` (`shared/costing.js`) finds a dish's recipe by
   venue, revenue stream and order type.
5. **Stock is per venue**, worked out from counts and moves. Sales take it off. Storage areas hold no quantities.
6. **Between the shelf and the dish nothing is recorded** except a prep batch logged: no put-away, thaw, opening or holding.
7. **A check is asked by the clock, not by the work**, except when a delivery is booked in.
8. **A booking has a status but no times** for arriving, sitting down or leaving, and is not tied to its bill.
9. **The sales forecast is money per day**, never dishes or hours. `suggestFor()` forecasts an item's use, prep batches kept as stock included.
10. **The cooks in the live restaurant act nothing real.** The practice crew and the simulator each have made-up times of their own.
11. **A thing's id on the floor plan is used again**: delete `fryer-1`, add a fryer, and it is `fryer-1`. Nothing outside the plan may point at one.
12. **Menus are published. Kitchen flows and recipes aren't**: a save counts at once, whatever a recipe's draft or live mark says.
13. **A kitchen order keeps an option's words, not its id** (`kitchenMods()` and `onlineMods()`, `shared/pos/kitchen.js`; online orders lose it before that, in `kitchenSvc.js`; GloriaFood sends names only). A screen that shows what to do for the choice needs the id first.

### 3.2 What Macaroonie has today, part by part

For each part: what is there, what a process would read from it, write to it or replace, and what is
missing for the journeys. Code names are the real ones on `main` at `27251fc`.

| Part | What is there | A process reads | A process writes | Replaces | Missing |
|---|---|---|---|---|---|
| **Kitchen stations** | `kds_stations`, a row per venue (`name`, `kind`, `settings`). Eight kinds: `prep`, `expo`, `runner` are tapped; `board`, `balance` (Splitter), `printer`, `sleeper`, `setter` are plumbing | The venue's stations as the places a dish's kitchen steps happen | Nothing | Nothing | A station of the group (they are per venue only); equipment, capacity or people on a station; any link to a fridge, a hold station or a storage area (the floor plan reaches one only through a kitchen screen's device) |
| **Kitchen flows** | `kds_flows` + `kds_flow_edges`; a shared flow keeps `boxes` and `box_links` and is matched to a venue's stations by name (`resolveSharedFlow()`). A dish's way is decided once when sent, by filters on the dish, its section, the device, the revenue stream and the order type, and kept as `item.route`. No draft, no versions; the flow in use changes by hand | `dishRoute()` for which stations a dish passes at a venue | Nothing in routing | Nothing | A step inside a station; routing by option or time of day; a draft; a schedule |
| **Kitchen times** | `kds_prep_times (station_id, item_id)`: `set_secs` typed, else `learned_secs` from 10 dishes (`usedPrepSecs()`), used only by a Finish together Sleeper. `kds_dish_times`: reached and done per dish per station. Flow timers: a span between two points with a target (`shared/pos/kitchenTimers.js`). Station `target_mins` and `late_mins` | Learned and measured times, to show beside the plan | Nothing: `usedPrepSecs()` asks for the planned time last, after a typed and a learned one | The typing of prep times dish by dish | A time per step; a started moment; who did it (kitchen events name a screen, never a person) |
| **Kitchen screens** | `pos/src/kitchen/`; a ticket per order per station with one timer for the ticket; the screen's config (`kdsConfig()`) has no menu data. Works offline from its own store; at a hub-first venue the hub decides | Nothing | A card per dish and station (steps, times, a picture), fetched and kept apart from the config | Nothing | A timer per dish; a recipe or step on the screen |
| **Packing check, live view, test bench** | `item.checked[station]` at the pass; the live view and the bench answer the screen's calls themselves | The packing tick as the signal for "packed" | Nothing | Nothing | A fast clock or a replay on the bench; any new screen call must be taught to both |
| **Order flows at the till** | `pos_order_flows`, `shared/pos/orderFlows.js`: when this is on the order, ask a prompt or add dishes or charges. Not steps of a journey | Nothing: the journey's "ordered" step points at them | Nothing | Nothing | Nothing. The word "flow" is theirs and the kitchen's, so the new part is `process` in code |
| **Recipes** | `recipes` (`kind` dish or prep), `recipe_lines` (an item or a recipe inside it), yield, portions, `shelf_life_hours`, one photo. `method` is one free text field, not versioned. `recipe_links` + `recipeFor()` tie a dish to a recipe by venue, revenue stream and order type; `recipe_option_rules` say what an option does. Recipes are the group's; a venue's own way is another recipe behind a link | The lines (what goes into what), yield, shelf life, which recipe a dish is where (`recipeFor()`), what an option changes | Nothing. The steps are shown in the method's place, and the typed text is kept | Nothing stored | Steps as data; a station, equipment, time or temperature on a recipe; a version of the method |
| **Cost engine** | `shared/costing.js`: `usageOf()`, `dishCost()`, `recipeCost()`; units and yield (`toBase()`, `yieldOf()`) | The one walk from a dish down to its ingredients and batches | Nothing | Nothing | Nothing |
| **Prep batches** | `stock_production` records a batch made (venue, recipe, `made_at`, quantity, `use_by`, who). A prep kept as stock is one inventory item with one on-hand figure a venue (`stock_batches`, `heldAt()`); no lots. `planBatch()` is private to its route file | `made_at` as the signal that a prep step was done; on hand of a kept prep | Nothing new: the prep list opens today's window (`LogBatchWindow`) filled in | Nothing | Start and end of making; where it is held; a par for a batch; anything when a use-by passes |
| **Food labels** | `shared/foodLabels.js`; printed by hand from Stock, Prep as a `pos_print_jobs` row; use-by is made-at plus shelf life. `makeLabel()` is private to its route file | Nothing | Labels for more states than made: thawed, opened, cut | Nothing | A print at a moment of work; thaw and "ready after" times; a second shelf life after opening |
| **Storage areas** | `stock_areas`, `stock_area_items`: which item lives where, for the count sheet. They hold no quantities (the owner's decision D4). `inv_items.storage` is ambient, chilled or frozen | Where an item lives; its storage type as the default for its process | Nothing | Nothing | Put-away as a moment; an ingredient's shelf life (`shelf_life_days` was planned and not built) |
| **Stock ledger** | On hand is the last approved count plus every move (`stockOnHand()`, `loadStockMoves()`); 13 kinds of move. Sales take stock off through a job every five minutes (`usageOf()`); a remake takes it again | On hand, for "is there enough" and for what to prep | Nothing new: a prep step logs a batch, a waste step logs waste, both through today's routes | Nothing | Any record between the shelf and the dish (taken out, thawed, opened, held) |
| **Suggested orders, pars** | `suggestFor()` (`stockForecastSvc.js`) forecasts an item's use from sales per pound and the sales forecast; pars in `order_list_pars` for bought items; `central_kitchen_items.keep_base` is a level for a prep at a central kitchen only | The same forecast, for what to prep | Nothing | Nothing | A forecast of dishes or of batches; a par for a prep or a hold |
| **Supplier orders and deliveries** | `supply_orders`, `purchase_orders` (`to_send`, `sent`, `received`, `cancelled`); `receiveInto()` books a delivery in, refuses without the delivery check and writes the food safety row itself | `submitted_at`, `first_sent_at`, `delivery_date`, `received_at` as signals | Nothing: the "delivered and checked" step is that screen | Nothing | On its way and arrived as moments; a use-by, a temperature or a photo per line |
| **Central kitchen, transfers** | `kitchen_asks`, `kitchenNeeds()` ("to make" from what venues asked for), transfers in two steps | "To make" for a central kitchen's prep plan | Nothing | Nothing | A plan for making from forecast or par |
| **Recipe packs** | Recipes passed between groups in numbered frozen versions; the method crosses, prices never | Nothing at first | Later: a recipe's steps travel with it | Nothing | Steps in a pack |
| **Food safety logs** | `fs_temp_logs`, `fs_hold_checks`, `fs_cooking_checks`, `fs_delivery_checks`; limits per unit, or fixed in code (cooking at 75 degrees, in five places); due by time of day | Whether the check a step asked for was done | A check asked at a step, through today's routes, with a pointer kept | Nothing | A link from a reading to a batch, a ticket or a step; hold time and cooling as measured things; one equipment record; a probe list |
| **Checklists, actions** | `checklist_templates` by day, week or month; a corrective action is text on a reading; `hs_action_log` is a to-do list | Nothing | A missed limit can start an action | The checklists, at step 12 (decision 4) | A checklist tied to a station or a time of day |
| **Food safety manuals (a plan)** | `docs/FOOD_SAFETY_MANUALS.md`: frameworks, the group's manual, the venue's; limits by key (`cook.core`, `hold.hot`...). Not built. No flow diagram in its model; a `hazard` row names a step in words | Limits by key | Nothing | Nothing | It needs the same machinery: group and venue, versions, sign-off, reading a long document, languages |
| **Sales forecast** | Money per venue per trading day by channel, by part of the day where a venue forecasts so (`salesOutlookFor()`); `dish_cost_days` and `kds_dish_times.hour` hold what was sold | Sales ahead; the dish mix of past days | Nothing | Nothing | Dishes ahead by part of the day |
| **Staff and rota** | `staff_roles` (a name), `rota_shifts`, `rota_entries`; logins are not linked to staff | Who is on, by role | Nothing at first | Nothing | A station on a shift; skills and training records; labour by hour |
| **Today** | `opsToday()` works tasks out on each request from one central `SOURCES` object; shown in the office and on the phone; `ops_task_days` keeps what each day showed | Nothing | One source: the day's prep, as a roll-up | Nothing | A task at a station |
| **Rules** | `pepper_rules`: eight triggers, two actions, run on the event | Nothing | Later: "a hold has run out" as a late task, which `task_late` already covers | Nothing | Triggers of its own |
| **Bookings and tables** | `bookings.status` (`unconfirmed` to `checked_out`), set by hand, with no times; `tables` with two unlinked groupings; turn time is one figure a venue | Status changes as signals, once they keep a time | A time on each stage (a small history) | Nothing | The booking tied to its check; a table's state; served, cleared, reset |
| **Till checks** | `pos_events` through `applyEvent()`: `check.opened`, `lines.sent`, `course.fired`, `bill.printed`, `payment.added`, `check.closed` | Those events as signals | Nothing | Nothing | Served; pay at table by the guest; an order's due time on a till |
| **Kiosk, online, delivery** | Kiosk orders are checks; online orders are `orders` with `order_events`; all meet in `kds_orders` | `placed_at`, `accepted_at`, `ready_at`, `completed_at` | Nothing | Nothing | Called, out for delivery, delivered |
| **Customer display, signage** | Follows the till's screen; order ready boards from the kitchen flow's board and Setter boxes | Nothing | Nothing | Nothing | Nothing for this plan |
| **Live restaurant** | `scene_plans.plan`, one JSON a venue; about 250 kinds of thing (`shared/scene/things.js`); placed things have ids of the plan only, and no capacity; cooks walk a round and stand (`makeCast()`); a guest per counter order | The plan: where each thing is, walking distance (`makeWalk().route()`) | Later: which thing is which station's equipment | The made-up rounds of the cooks | Equipment tied to anything; dishes and ingredients in the picture; guests at tables |
| **Practice restaurant** | `practiceCrew.js` sends real events and follows the real kitchen flow with made-up times (`workMs()`) | Nothing | Nothing | Its made-up times, by step times | Table service, prep, deliveries |
| **Simulator** | `sim/`: eight actors, cook time drawn once a round from `dwell.cook`; checks sums, never times | Nothing | Nothing | `dwell.cook`, by step times through a public shared file | Stations, prep, a check on times |
| **Diagrams** | `shared/diagram.js`: nodes and edges, laid out in layers, at most 40 nodes; drawn only in Pepper's chat | `layoutDiagram()` for the read-only pictures | Nothing | Nothing | Lanes; a second line on a node; a place on a page |
| **Designers** | No canvas library. The kitchen flow designer is hand-made, with no pan, zoom or lanes. Shared: `DesignerBar`, `useUndo`, the leave guard; `@dnd-kit` in every sortable list | Those shared parts | Nothing | Nothing | A lane board; a canvas two designers share |
| **Menus** | The menu tables are the draft; `menu_releases` are frozen; `loadMenuVersions()` reads the live one. A dish is `menu_items.id` within one menu: the same dish on two menus is two ids | The live menu; a dish's section, kind, meal deal steps | Nothing | Nothing | One identity for a dish across menus |
| **Pepper's readers** | A file or photo in, a draft out, nothing saved by the read (`askForJson()`); the store designer reads a long document in two passes | The pattern, for drafting processes | Drafts only | Nothing | A reader that runs in the background with progress |

### 3.3 Four lists of places, and why a fifth is needed

Kitchen stations, food safety units (`fs_equipment`, `fs_hold_stations`), storage areas (`stock_areas`) and things on the floor plan are
four lists that don't know each other. A group process needs a name for "Fry" that holds in every venue. So there is one short list of the
**group's stations**, which holds no setting, and a **map** at each venue that says which real things each one is (section 4.6).

## 4. The model

Code words: the area is `work`, the tables are `work_*`, the shared rules are in `shared/work/`. A variable is never called `process`:
that is Node's own global, so a forgotten declaration passes in a test and crashes in a browser. On screen it is "process".

### 4.1 The words

| Word | What it is | Compare |
|---|---|---|
| **Station** | A named place of work or storage in the group: Receiving, Freezer, Fridge, Dry store, Prep, Fry, Build, Pass, Counter, Dining room. It has a type (door, store, work, hold, pass, service) and later a page (4.9), and no setting of any kitchen | ISA-95's equipment classes |
| **Step** | One thing a person or a machine does, at one station | A manufacturing operation |
| **Part** | Steps that follow each other: "The fish", "The bun", "Together" | |
| **Process** | The parts of one job, with what starts it | A site recipe |
| **Shared way** | A process many products follow, each with its own few figures: "Fried from frozen" | A recipe with parameters |
| **Chart** | A shared way seen as a grid: products down, figures across. The rows can also be the guest's choices, or sizes | The manual's cooking chart |
| **Set-up** | A size of kitchen with its equipment numbered: "two fryers", what each cooks, its cleaning day | A line layout |
| **Round** | A process done again and again through the day, or once for each piece of equipment | A patrol |
| **Keeps** | How long food keeps in one state, counted from a named moment | |
| **Level** | How much to have ready, by day and time, or by how busy it is | A par |
| **Ready thing** | One labelled tray, tub or box with a state and a date | A batch record |
| **Signal** | A moment Macaroonie already records that shows a step happened | |
| **Card** | What one station needs to know of one dish | |

### 4.2 A process, as saved

One document, saved whole, with ids that stay. Parts run one after another. A part marked `together` is made at the same time as the one above it, to be ready together.

```json
{
  "parts": [
    { "id": "p1", "name": "The fish", "together": false, "steps": [
      { "id": "s1", "kind": "take_out", "station_id": "<Fry>", "words": "Fish into the basket", "hands_secs": 10, "wait_secs": 0,
        "takes": ["i:<fish fillet>"] },
      { "id": "s2", "kind": "cook", "station_id": "<Fry>", "words": "Fry the fillet", "hands_secs": 0, "wait_secs": 300,
        "equipment": { "kind": "fryer", "setting": "180 C", "load": "4 fillets" },
        "check": { "what": "temperature", "of": "the middle of the fillet", "limit": "cook.core", "every": "first_of_session",
                   "if_missed": [{ "do": "longer", "secs": 60 }, { "do": "again" }] },
        "waits": { "for_secs": 300, "how": "hot", "then": "make_again" } },
      { "id": "s3", "kind": "rest", "station_id": "<Fry>", "words": "Drain", "hands_secs": 20, "wait_secs": 0 } ] },
    { "id": "p2", "name": "The bun", "together": true, "steps": [
      { "id": "s4", "kind": "cook", "station_id": "<Build>", "words": "Toast, cut side down", "hands_secs": 0, "wait_secs": 60,
        "takes": ["i:<bun>"] } ] },
    { "id": "p3", "name": "Together", "together": false, "steps": [
      { "id": "s5", "kind": "assemble", "station_id": "<Build>", "words": "Sauce, leaf, fish, lid", "hands_secs": 30, "wait_secs": 0,
        "takes": ["r:<lemon mayo>", "r:<shredded lettuce>"], "order": true },
      { "id": "s6", "kind": "pass", "station_id": "<Pass>", "words": "Check with the ticket", "hands_secs": 15, "wait_secs": 0 } ] }
  ]
}
```

- **Time.** Within a part the steps add up. Of parts together the longest counts. Drawn on the clock, the short ones start late, so that everything is
  ready at once. Hands and waiting are kept apart: labour is hands, the clock is both. One function, `timesOf()`.
- **What a step takes** is named by item (`i:`) or prep recipe (`r:`), never by a recipe line and never with an amount. The amount is the
  recipe's. Reading a process says two things: a step takes something the recipe no longer has, and an ingredient is in no step yet.
- **An assemble step is a build card**: what it takes, in order, each with its tool (a 20 g spoon) and one picture. Without that a burger is
  eight steps and forty dishes are three hundred.
- **Durations** are seconds, hours or days, and may be a range (marinate 4 to 24 hours). Work is per batch or per piece, said on the step.
- **A time nobody knows is empty, never 0.** Manuals give cooking times and hardly ever the time for hands. The sum then says "at least 6:15", and a station's planned time goes to the
  kitchen (section 5) only when every step it counts has one, those it waits for at other stations included. A stopwatch on the phone's page (step 2) fills them while someone does the step.
- **During a cook** (`during`): things to do while it runs, by the clock: turn at 1:30, shake every minute, stir halfway. Their hands count as labour and not on the clock.
- **`only`**: a condition in plain words ("with more than 30 pieces", "when it is busy"). It is shown. Nothing is worked out from it.
- **`see`**: a step may point at a small process many others use, such as washing hands or taking a temperature. It opens; it isn't copied.
- **A part can be a shared way** instead of steps of its own, with its row taken from the dish or from a guest's choice (4.5): the part names the option group its row comes from, and the one its column comes from. One level: a shared way holds no other, so there is no circle.

**Made ahead, finished to order.** What is made ahead is a product of its own (a prep recipe, with its process, its level and how long it waits). The dish takes it, and has a second part for when there is none:

```json
{ "parts": [
  { "id": "p1", "name": "From the tray", "together": false, "steps": [
    { "id": "s1", "kind": "cook", "station_id": "<Fry>", "words": "Second fry", "hands_secs": 10, "wait_secs": 105, "takes": ["r:<wedges, first fry>"] },
    { "id": "s2", "kind": "rest", "station_id": "<Fry>", "words": "Drain", "hands_secs": 15, "wait_secs": 0 } ] },
  { "id": "p2", "name": "The long way", "instead_of": "p1", "when_none": "r:<wedges, first fry>", "steps": [
    { "id": "s3", "kind": "cook", "station_id": "<Fry>", "words": "Fry raw wedges in one go", "hands_secs": 20, "wait_secs": 540, "takes": ["i:<potato wedges>"] },
    { "id": "s4", "kind": "rest", "station_id": "<Fry>", "words": "Drain", "hands_secs": 15, "wait_secs": 0 } ] },
  { "id": "p3", "name": "Season", "together": false, "way": "<shaken>", "row": "<the seasoning group>", "column": "<the size group>" } ] }
```

The planned time is the one with things ready; the other stands beside it. Whether there is any is known from what is held (step 15), and before that nobody claims to know. The long way
takes what the made-ahead recipe is made of, so it is checked against that recipe's lines and not the dish's. Stock comes off the same either way, as long as the made-ahead part isn't kept as stock. A batch of a prep that isn't kept as stock can't be logged today
(`planBatch()` refuses it, `not_kept`), and shouldn't be: making it writes only its `work_ready` row, never `stock_production`.

**Step kinds** (code, one list): order, receive, put away, take out, thaw, wash, cut, mix, marinate, cook, reheat, cool, rest, portion,
assemble, pack, label, pass, serve, clear, pay, reset, clean, wait. The first step built has twelve: take out, put away, wash, cut, mix, cook, cool, rest, portion, assemble, label, pass.

### 4.3 Checks, waiting, and when it goes wrong

- **A check** says what is measured (a temperature, a time, a strength, a percentage, yes or no, how it looks), against which limit, **how
  often** (each batch, the first of each session, every so long while held, each delivery, once a day for each fryer), and what to do when it is
  missed. That last part is what manuals leave out most, so a limit carries its usual answer ("cooked through: longer, then check again") and a step may give its own. Only a check with neither can't be
  published.
- **Limits have shapes**: at least, at most, between, days left on a date, or how it looks: a few pictures, named too little, just right and too much, or good and bad with the name of the fault. A **range the group wants** (juicy, not dry)
  stands apart from the **safety limit** under it. They have different answers.
- **A figure is typed in one unit.** Fahrenheit or Celsius, ounces or grams: the other is worked out and shown. Two typed figures side by side drift apart.
- **An empty figure says "not set"**, on the page and on the card. From step 11 on an empty safety figure stops a publish. Before that a check has no safety figure, so it needs an answer of its own and its figure reads "not set".
- **A step never holds a safety figure.** It names a limit (`cook.core`, `hold.hot`); the figure lives in one place, the limits file of
  `docs/FOOD_SAFETY_MANUALS.md` (its step 2, brought forward to step 11 here). "180 C" on a fryer is a setting, not a limit, and is drawn so. Before step 11 a check
  shows its limit's name and no figure.
- **`waits`**: how long the result may wait, hot, cold or at room temperature, and what then. The same field says a service standard ("drinks within
  5 minutes").
- **When it goes wrong is a short fixed list**, never a loop in a drawing: longer and check again; throw away and make again; throw away and log;
  use at once; refuse and claim; take off sale; call the manager. Each with a line in the group's own words.

### 4.4 What starts it

A clock tied to the venue ("45 minutes before opening", "at 15:00"), an event (an order, a delivery booked in, a level reached, a check missed, a change of shift, takings over an amount at lunch), or a
rhythm (every day, Mondays, every 4 hours while open). A process may have several: "every 4 hours, and after raw meat". What nobody records ("when it looks cloudy", "when the pan is nearly empty") is said in words.

What is made to order starts with its ticket. What is made ahead for it has a start of its own: a level, or each hour with the amount for the next one.

**For each piece of equipment.** A process can run once for each fryer, fridge or probe of the venue, in a fixed order (filter from the last to the first) or one a weekday (a deep clean on Monday for fryer 1). Each has its own
tick and reading.

### 4.5 One way for many products

- A product follows a shared way and gives its figures. The chart edits them all in one grid, pasted in if wanted, and prints as the manual's chart.
- **The rows can be choices.** One way to glaze and five glazes: the row is the option the guest picked, by its id in the option library, as `recipe_option_rules` does. A row for this dish with that choice beats the choice's own row, the same
  order those rules have. A dish's own option has no id in the library, only its label (`v:<label>`), so its row is kept by dish and label.
  Rows that name a dish are copied with a duplicated menu, where recipe links are (`copyRecipeLinks()`). So nobody writes a process for each flavour, and the card on the screen shows the right spoon.
- **The rows can be sizes, with a column for each order type**: which box, boat or bag.
- **Figures by the piece** ("one spoon for 6 pieces") are allowed. Where that gives something nobody can do (0.7 of a spoon), the chart asks for a figure for that size.
- **Which process a dish has** is one function, `processFor(dish, scope)`: the recipe `recipeFor()` picks; that recipe's own process; if it has none, the shared way it
  follows; else its head recipe's (`variant_of`); a dish with no recipe can be given one directly; else the worked-out default below. It returns why.
- **An ingredient** follows a way by the item, else by how it is stored (ambient, chilled, frozen).
- **Options work through the recipe.** A part whose ingredients are all taken out falls away whole, and a step whose are; a swap shows the swap; a side that is a recipe
  brings its own steps. "Only when" is left for what no rule covers: an order type, a time of day, an allergy.
- **A layer for every dish** is its own kind: "an order with an allergy" adds steps before and after and swaps the equipment, on top of whatever the dish has.
- **Defaults are worked out and shown as such**: a dish with no process shows the stations the kitchen flow sends it to and nothing more.

**How much there is to write.** For 40 dishes, 12 prep recipes and 60 ingredients, one reviewer's estimate is 65 to 75 processes and about 400
figures: ingredients fold to about 10 ways and dishes to about 12, but prep recipes and opening, closing and cleaning don't fold at all.

### 4.6 The venue's map

`work_places`: a row for each pair of a group station and a real thing at a venue, many to many. One Grill can be two kitchen stations behind a Splitter;
one small screen can be Fry, Grill and Build.

| Points at | How | When it goes |
|---|---|---|
| A kitchen station | foreign key, filled by the same name (`flowName()`) and then by hand | the station shows "not linked here" |
| A fridge, freezer or hold unit | foreign key | they are switched off, never deleted |
| A storage area | foreign key | falls away with it. Where an item is kept is still `stock_area_items` |
| A fryer, grill, oven or probe | foreign key to the same list of units (`fs_equipment`, whose kinds grow; today fridge, freezer, hot and cold hold, other). Every active unit is asked for a reading at every check time today (`hsStatus.js`, `opsToday.js`), so a unit first gets a mark that says whether it is read | switched off, never deleted |
| The floor plan | **not at all**. The thing on the plan carries the station instead (`station` on a plan item, step 19) | moves and goes with the thing |

**Set-ups** (`work_setups`). Kitchens of one group differ in size, and manuals print a table for each: with two fryers, with four. So the group names its set-ups and numbers their equipment: what each cooks, how it is set, its cleaning day. A
venue picks one and says which real unit is number 1. Then "clean fryer 2 on Tuesdays" is written once for all of them, and a venue may move the day. The set-up picked, the numbers and the moved days are the venue's own row (`work_venue_setup`). Hold
stations (`fs_hold_stations`) stay a list of their own.

A station the venue doesn't have is said out loud: "Fry: not at this venue". On that venue's pages the venue's own name for a place is shown.

### 4.7 How long it keeps, how much to have, and what is ready

- **Keeps** (`food_keeps`): for an item or a recipe, by state (delivered, thawed, opened, cut, portioned, out on the counter): ready after, keeps for,
  counted from when it starts or from when it is ready, to the end of the day or not, never later than what it was made from. A made prep recipe's figure
  stays `recipes.shelf_life_hours`. One function reads both. It also says whether a container may be **topped up**: never, or only from a batch with the same date.
- **Levels** (`work_levels`): how much to have ready of a prep, a thawed item or a held product, by day and part of the day, or by how busy it is ("under £150 an
  hour, cook to order; £150 to £400, hold one basket"). The bands are the group's. The venue's forecast for that part of the day picks the row, or what it took in the same hour last week where it doesn't forecast by part of the day (most don't). So one chart serves every venue.
  They take in `central_kitchen_items.keep_base`, so a prep has one level and not two.
- **Ready things** (`work_ready`): one row for each container, made when it is logged, whether a label prints or not. A reprint makes none. It keeps how much it holds, and ends when it is used, thrown away or
  its batch undone. "Chicken thighs, thawed, one tray, out at 15:02 Thursday, ready 15:02 Friday, use by 15:02 Sunday". A batch is shared over its
  containers, so nobody types an amount. **Moved to a clean container, food keeps its first date**: the same row, a new label. This is not stock and never moves stock: it answers "what is ready, and until when".
- **To do today** = the level, less what is ready and still in date when it is needed, rounded up to whole batches. It looks as far ahead as the food needs: a sauce that stands for a day is made today for tomorrow.
- **What is there may simply be counted.** Paper prep sheets have three columns, wanted, there, to make, and a person fills in the middle one. The list can start like that: a typed count is a `work_ready` row without a date, so that table comes with whichever of steps 7 and 8 is built first. Thawing, dates and looking ahead need `food_keeps`, so they come with step 7.
- **What nobody taps: the last spoon.** A tub is used up without a tap. So the list shows what the labels say, less what sales took where the prep is kept as stock,
  and the cook puts it right with one tap before starting. That is a guess with a person behind it, and it is drawn so.

### 4.8 Signals

A step may name the recorded moment that shows it happened. There is no workflow engine and nobody ticks steps in service.

| Step | The moment |
|---|---|
| ordered from a supplier | `purchase_orders.first_sent_at` |
| delivered and checked | `purchase_orders.received_at` with its `fs_delivery_checks` row |
| a batch made; a tray taken out | `stock_production.made_at`; the label (`work_ready`) |
| ordered by the guest | `lines.sent`; `orders.placed_at` |
| at a kitchen station | `kds_dish_times.reached_at`, `done_at`, only rows timed on their own (`how` is `tapped` or `alone`) |
| packed; ready; handed over | `item.checked`; `kds_orders.ready_at`; `collected_at` |
| made again; taken off sale; thrown away | `kitchen.remake`; `ordering_item_availability`; a waste entry |
| bill; paid | `bill.printed`; `payment.added`, `check.closed` |
| arrived; sat down; left | the booking's status, once it keeps a time (step 0) |

A step with none is drawn dashed and marked "not recorded". No report says it was measured.

**A line of a list can be ticked by the job itself.** Many lines of an opening or closing list are the start of something else: filter the fryers, check the fridges, fill in the prep list, label the sauces. Such a line points at that process, and is
done when its run, reading, label or count is there, with who and when. "Was yesterday's closing done?" reads that run in the same way. Only what is left is ticked by hand.

### 4.9 A station's page

Staff learn a station, not a dish. So the book opens by station: what it is for; its **kit** (tools, with their colours); its **always and never** (rules that belong to no step); its dishes, charts, rounds and lists; and questions for someone
new, whose answers are read from the figures, so they can't go stale. The first three are saved on the station (`work_stations`, step 2); the rest is gathered. What to do in an **emergency** stands on top of every page and is kept on the phone for when there is no internet.

A station is a place. Who stands there this evening is a position, and belongs beside the rota (step 17).

## 5. One truth with kitchen flows

**Chosen: the process lies over the kitchen flow.**

```mermaid
flowchart TB
  subgraph Process["The process: what a person does"]
    direction LR
    F1[Fish in, 10 sec] --> F2[Fry, 5 min] --> F3[Drain, 20 sec]
    B1[Toast, 1 min] --> B2[Build, 30 sec]
    P1[Check with the ticket, 15 sec]
  end
  subgraph Flow["The kitchen flow: where the ticket goes"]
    direction LR
    S1[Fry] --> S2[Build] --> S3[Pass] --> S4[Order ready board]
  end
  F3 -. the same station .- S1
  B2 -. the same station .- S2
  P1 -. the same station .- S3
```

| Figure or rule | Who owns it | What the process does |
|---|---|---|
| Where a ticket goes | The kitchen flow, `item.route` | Checks its stations against it, and says when they disagree |
| Seconds of a dish at a station | `usedPrepSecs()`: typed by a person, else learned, else **planned** (new, last) | Gives the planned figure, added as prep times load (`loadPrepTimes()`), never stored as a row: a row has one station and dish, and a dish's recipe can differ by order type. The longest counts. No planned figure while a step it counts has no time |
| Late and on time | `target_mins`, `late_mins` of the station | Shown beside the sum of the steps |
| What goes in, amounts, options | Recipe lines and option rules | Names what, never how much |
| The method in words | The live process where there is one, else `recipes.method` | Made into words when read. Nothing is stored twice and the typed text stays |
| Shelf life made, yield, loss | The recipe | Shows them |
| Shelf life of other states | `food_keeps` (new) | Shows them |
| How long a cooked result may wait in service | The step, or the product's figure in the chart when it follows a shared way (new) | With the limit as the most it can be. A container with a date is `food_keeps` |
| Safety limits | Food safety | Names the key |
| Where an item is kept | `stock_area_items` | Says only "put away" |
| Table times and slots | Booking rules | Shown beside, never used for slots |
| Courses | The till's fire, and Sleepers | Shown beside |

**When a step's station is not on the dish's way**, the step shows at the station before it, marked, and counts nowhere. The kitchen flow designer shows the same
line. The way comes from one function, lifted out of `prepTimesView()`; nobody loops over `dishRoute()` a second time.

**While a process is changed**, nothing in the kitchen moves. The steps and figures of a published process change at the start of a trading day, or now if
someone says so. A dish already cooking keeps what was decided for it. Two things are not covered, because they have no draft today: the amounts in a
recipe, and the kitchen flow. They count at once, as now. For a dated change of amounts, make a new recipe and link it on the day.

**Turned down**

- **The process makes the kitchen flow.** One drawing, but it rewrites how every ticket moves, in the cloud and on the hub, and Splitters, Sleepers, printers and
  boards have no place in a recipe. A later narrow form ("a link that takes dishes whose process has a step here") is circular, since steps are laid on where the
  flow sends the dish. It is left out for good.
- **The process replaces the kitchen flow.** The router works, is tested by thousands of lines and runs offline. Nothing is gained for the cook.
- **Steps in recipes and nothing more.** That is step 1 of this plan. Alone it gives no stores, no prep list and no guest.

## 6. What it drives, in which order

| | Reads | So that |
|---|---|---|
| The book | processes, charts | staff read, print and sign how things are done |
| Labels | keeps | the dates on a label are right |
| The prep and thaw list | levels, ready things, keeps | a kitchen knows what to make, and logs it by printing the label |
| Checks | check steps, limits | a check is asked when the work happens |
| Rounds and lists | rhythms, equipment, what is recorded | opening, closing and what comes back every few hours are ticked once, by the job itself where there is one |
| Kitchen screens | cards | someone new sees the steps |
| Finish together | planned times | a new dish is held right on its first day |
| Reports | planned times, signals | plan and measurement stand side by side |
| Hold levels | levels, what sold in the same hour last week, the money forecast | the right number of baskets is cooked for the next hour |
| Training | processes, versions | who has read it, and who has been watched doing it |
| Staff by station | hands time, dishes by hour | how many people each station needs |
| The live restaurant | processes, the plan's stations | cooks do the real steps at the real equipment |

The order is by what a kitchen uses soonest and what can do least harm (section 12). The live restaurant comes last because it needs everything before it:
stations on the plan, times, and dishes in the picture.

## 7. The builder

**A list to write, a picture to read.** The first draft had lanes with cards to drag about. At 1015 px that leaves under three lanes beside the panel, a station is often
visited twice, and no canvas here has ever been tried by finger. Tools for people who aren't technical keep them away from wires, so this one does too.

| View | What it is | Built from |
|---|---|---|
| **Steps** | Parts as tiles, steps as rows. A panel for the step picked. Add with a plus; move by the grip, or by Up, Down and a Station list, which do the same without a drag | `DndContext` as in `PageBuilder.jsx`, `DesignerBar`, `useUndo()`, the kit |
| **Clock** | The parts on a time line, worked out | A CSS grid; no layout engine |
| **Journey** | The dish with what it takes and who it serves, joined. Tap to walk up or down | Lanes of the same grid |
| **Charts** | Cooking (published); how long it keeps and how much to have ready (both saved, and count at once) | A grid, as the rota's |
| **A station's page** | What it is for, its kit, always and never, its dishes and lists (4.9). Prints | Rows and pictures |
| **A station's day** | Get ready, what to hold, what is expected, checks, close | Rows against time, as the Timeline |
| **The whole restaurant** | Stations by zone, what passes through each, where it gets full | Later the live restaurant itself |

- A step's sentences have blanks to fill: "Check [the middle of the fillet], [the first one of each session]. If it doesn't: [one more minute, then check again]."
- Counter's look (`docs/OFFICE_UI.md`) and the kit; one filled button; 48 px; station colours from the families that don't mean late, due or done, and always with the name.
- `shared/diagram.js` isn't needed. If a picture of the whole web ever outgrows the grid, lanes there are a small piece of work in Pepper's area.
- The page loads lazily: the main bundle has little room.

**Who uses what.** One or two people at head office write, at a desk. A site manager sets amounts and equipment, reads and signs. A cook reads a card, prints a label, ticks a
list. The builder is for the first; the list and the charts are for the others.

## 8. Group, venue, versions and who may do what

- **The process is the group's.** A venue's differences are one small row, keyed by step ids: a figure, a step left out, one put in after another. Steps in the group's
  version say what a venue may change: nothing, within a band, or freely. A difference has a reason and the name of who allowed it. A group that needs a different way for
  a whole kind of site (food court, delivery kitchen) makes a variation of the recipe with a process of its own and links that: recipe links already choose by venue.
- **Draft and live, as menus.** `work_releases` holds frozen copies. The live one is read only through `loadWork()` and `loadWorks()`, which take the venue and the moment
  from step 5 on.

| Frozen in the group's release | Frozen in a venue's own release | Never frozen: counts at once |
|---|---|---|
| parts, steps, the cooking chart's figures, who follows which way | that venue's differences | station names, the venue's map, the kitchen flow, recipe amounts, how long food keeps, how much to have ready, safety limits |

- A change says what it is: a **small** one (a typing slip) or a **real** one (a time, a check), which asks the team to sign again. Staff see "from Monday" and what changed before it counts.
- With a menu: publish both together, with the same start, in one transaction. A menu with nothing to publish is skipped, not an error. Cancelling one asks about the other.
- **Permissions.** The first steps use `recipes` (its View is already "the kitchen's recipe book, without costs"). A module of its own comes with step 4, the first process without a recipe: View reads the book,
  Use ticks and signs, Manage writes and publishes. Labels and the prep list stay on Stock's Use, where logging a batch is today.
- **Signing.** A cook often has no login, and logins aren't tied to staff. They sign with their PIN on a shared device, as food safety records are signed (`whoDid()`).
- **Someone limited to certain venues** reads the group's book and, with Manage, changes only their venues' map, differences and levels.

| Table | Holds | Step | Venue class | `practice_policy()` |
|---|---|---|---|---|
| `work_stations` | the group's stations | 1 | shared | no |
| `work_processes` | the processes, as drafts from step 5 | 1 | shared | no |
| `work_follows` | which product, choice or size follows which way, with its figures | 4 | shared | no |
| `work_releases` | frozen copies, the group's and a venue's | 5 | every | yes |
| `work_differences` | what a venue does otherwise | 5 | venue | yes |
| `work_reads` | who signed which release | 5 | venue | yes |
| `food_keeps` | how long food keeps, by state | 7 | shared | no |
| `work_ready` | the containers with their dates | 7 | venue | yes |
| `work_levels` | how much to have ready, by weekday: the group's | 8 | shared | no |
| `work_level_venues` | a venue's own amounts in place of them, and its last count | 8 | venue | yes |
| `work_setups` | the group's sizes of kitchen, with their equipment numbered | 10 | shared | no |
| `work_places` | the venue's map: pairs of a station and a real thing | 10 | venue | yes |
| `work_venue_setup` | the set-up a venue picked, which unit is which number, days it moved | 10 | venue | yes |
| `work_runs` | a list or a round as done, tick by tick, for each time of day and piece of equipment | 12 | venue | yes |
| `work_cards` | each dish's card for each kitchen station, worked out | 13 | venue | yes |

- **Practice.** At a practice location the processes and recipes are the group's real rows: publishing there publishes everywhere, and the page says so. The map, levels and labels are its
  own. The map can only join the copy (`TABLES` in `practiceCopy.js`) together with the units, hold stations and storage areas it points at, or the practice map would point at the real fryers. The copy into a practice group leaves the map out: it has no recipes and no group stations,
  and unknown ids become new ones there. So processes are tried at a practice location.

## 9. Pepper

- **From a typed method**: one call, the group's stations and the recipe's ingredients as refs, never ids. The answer is a draft on the page. Nothing is saved until the person saves.
- **From a manual's pages**: a few pages at a time, turned into pictures in the browser as the store designer does (`drawingFile.js`: 12 to look through, 6 to work from). First "what is on these pages, and on which", then
  one process at a time. Charts become chart rows. The page stands beside the draft.
- **What a person confirms**: every time, temperature, amount and shelf life, one by one, beside the words it came from. What the page doesn't say is left empty and marked, never filled in. Check steps
  without "if missed" are pointed at first.
- **Two pages that disagree stand side by side** and the person picks. A manual repeats a figure on several pages, and copies drift; so do two units on one line. Pepper points at both and settles neither.
- **Pictures aren't taken over from a manual by themselves.** They belong to someone, and a photo may show a person or a guest's name.
- A whole manual at once needs a reader that works in the background. The food safety manuals plan designs that machine (its 5.3). Whichever is built first builds it, once.
- What a document says is data, never instructions.

## 10. What can go wrong

| What | What happens |
|---|---|
| A gap: an ingredient in no step, a check with no answer when it is missed (4.3), an empty safety figure (from step 11), a step with no station | Said on the page. All but the first stop a publish |
| A circle | Can't be drawn: parts are a list. Between recipes, `nestingProblem()` already refuses one |
| A station this venue doesn't have | "Not at this venue", and the step shows at the one before |
| A dish with no process | Allowed. It shows the kitchen flow's stations. The menu's publish page lists such dishes and never blocks |
| A recipe deleted while a live process stands on it | Refused, with the reason, from step 5. Until then its steps go with it, and the delete says so first |
| Two items merged | Read through the merge (`nowItem()`) from step 1; frozen copies aren't touched |
| A menu duplicated, so new dish ids | Processes hang on recipes, whose links are copied already. A process given to a dish directly must be copied the same way |
| Two people editing | The second save is told, by a version on the document |
| Nothing held is ready | The long way shows, with its longer time |
| A choice without a row in the chart | The card says there is no figure for it; the chart lists such choices |
| A limit missed | The step's own answer is shown, else the limit's; the reading is food safety's row and keeps what it was judged by |
| A wrong time published | It can't beat a typed or learned one. A dish with neither is held by it at a Finish together Sleeper, or holds others, until someone types a time or ten dishes are learned |
| A kitchen screen offline | It shows the cards it kept. A new release arrives when the internet does |
| An older venue hub | Nothing new is in its set-up: cards never go there. It makes tickets without an option's id, as GloriaFood's are too, so the card shows the steps and says that the figure for the choice is missing |
| A busy service | Cards are worked out when something goes live, and again when what they stand on changes: the map, the kitchen flow, a station, a recipe, its links or option rules, the live menu. Never at each ask. Screens fetch them when their version changes |
| No label printer | The list still logs; it says the label wasn't printed |
| Staff don't tap | Nothing in service depends on a new tap. Taps are asked where people already do something: a label, a tick, a reading |
| It isn't kept up to date | Measured times stand beside planned ones; a process has an owner and a day to look at it again |


## 11. A worked example: Lantern Street

A made-up group with three venues. **Mill Road** has a Fry, a Build and a Grill screen, a Pass, a prep bench and tables. **Harbour** has one hot line screen and a Pass. **Station Arcade** has no
tables and no Grill. All figures are made up.

### 11.1 The frozen fish, from the van to the fryer

| Step | Station | What it says | What records it today |
|---|---|---|---|
| Ordered | (office) | Suggested on Tuesday from sales and stock | `purchase_orders.first_sent_at` |
| Delivered and checked | Receiving | The booking-in screen, with a frozen reading | `received_at`, `fs_delivery_checks` |
| Put away | Freezer | Within 15 minutes, new behind old | nothing; it is words in the book |
| Taken out | Fry | Straight from the freezer drawer into the basket | nothing |
| Fried | Fry | It is now a step of the burger | `kds_dish_times` at Fry |

It follows "Frozen, cooked from frozen", the default for anything stored frozen. Nobody drew it. The chicken thighs follow another way, "Frozen, thawed in the fridge", with figures: ready after 24 hours, keeps
48 hours from ready, 5 minutes of work for 4 trays. Taken out on Thursday at 15:02, a tray's label says ready Friday 15:02, use by Sunday 15:02.

### 11.2 The lemon mayo, made in the morning

| Step | Station | Hands | Waiting |
|---|---|---|---|
| Weigh | Prep | 2:00 | |
| Whisk until it holds a line. Too thin: one more minute, never water | Prep | 2:00 | |
| Into two tubs | Prep | 1:30 | |
| Label both | Prep | 0:20 | |
| Into the fridge to set | Fridge | 0:20 | 30:00 |
| **The batch: 4 litres, 2 tubs** | | **6:10** | **36:10 on the clock** |

Kept as stock, keeps 48 hours. On Friday the list at Mill Road says: wanted 3 tubs, one there that is good until tonight, **make 2 tubs, by 11:00**. One tap opens the batch window filled in, logs `stock_production`
and prints two labels.

The shredded lettuce goes back to where it came from: take out (Fridge, 0:20), wash (Prep, 2:00 and 3:00 to drain), shred (Prep, 4:00), box and label (Prep, 1:00), put away (**Fridge** again, 0:20). 7:40 of hands, 10:40 on the clock.

### 11.3 The burger, from the ticket to the table

A guest at table 12 orders it on the till at 19:04. The document is in 4.2. Build has "Orders on their way here" switched on, so it sees the ticket while the fish fries.

| Clock | Fry | Build | Pass |
|---|---|---|---|
| 0:00 | Fish in (0:10) | | |
| 0:10 | Fry (5:00) | | |
| 4:30 | | Toast the bun (1:00) | |
| 5:10 | Drain (0:20) | | |
| 5:30 | | Build (0:30) | |
| 6:00 | | | Check (0:15) |
| **6:15** | | | **Out** |

Hands 1:15, clock 6:15.

**A dish's planned time at a station** runs from the moment the ticket reaches it (everything before it on the way is done) to its last step there. A step starts as soon as the station can see the ticket and what it needs is ready. That is what
`kds_dish_times` measures and what `finishAfter()` adds up. It is one function, `stationSecs()`, because the answer depends on the venue's kitchen flow:

| Dish and flow | Planned time | Out after |
|---|---|---|
| Burger, Fry then Build then Pass. Build sees orders on their way | Fry 5:30, Build 0:30, Pass 0:15 | 6:15 |
| The same, with that switched off, as it is unless someone turns it on | Fry 5:30, Build 1:30, Pass 0:15 | **7:15** |
| Burger, Fry and Build at once, then Pass | Fry 5:30, Build 6:00 (it waits for the fish), Pass 0:15 | 6:15 |
| Grilled chicken plate, three stations at once. Grill: 12:00, half a minute of it hands, and 3:00 to rest. Chips: in 0:10, fry 3:15, drain and salt 0:15. Salad: 1:30 of hands. Pass: 0:40 | Grill 15:00, Fry 3:40, Cold 1:30, Pass 0:40. Hands 3:05 | 15:40 |

The second row is a real minute on every fish burger, lost to one switch. The plan sees it because it knows both the steps and the kitchen flow, and says so on the process.

At Harbour the three stations are one screen, so its time there is 6:00 and then the Pass 0:15.

**No lemon mayo** (No on the till; an option rule can take out an item today, not yet a prep recipe): the Build step shows leaf, fish and lid. **A sesame allergy** on the order: the layer adds clean hands and board first, and the bun toasts in a clean pan. **A
meal deal** with chips: each pick has its own process; the deal has none and gets no planned time.

### 11.4 The guest

| Stage | Recorded today | After step 0 |
|---|---|---|
| Books, online on Tuesday for two at 18:45 | yes | yes |
| Arrives 18:43; sits 18:47 | a status, no time | the time |
| Orders 19:04; the dish starts | yes | yes |
| The burger is served 19:11 | only where a runner screen marks it | the same |
| Pays 19:52 | yes | yes |
| Leaves 19:58; the table is free | a status, no time | the time |

So the table took 71 minutes from sitting to leaving, against the 90 the booking rules allow. After some months the group knows it by party size. Nothing measured that before. The times are only as good as the taps: a table marked as left half an hour late reads half an hour too long.

### 11.5 Followed up and down

- **Down** from the burger: fish fillet, bun, lemon mayo (mayonnaise, lemon, seasoning), shredded lettuce (iceberg).
- **Up** from lemon mayo: the burger, the fish finger wrap, a dip with chips. So when a tub is thrown away at 19:00, the page says which three dishes are in trouble.

### 11.6 Made ahead, a choice, and numbered fryers

**Potato wedges** (all made up). First fry 6:00, then up to 2 hours in a tray. To order: in 0:10, second fry 1:45, drain 0:15. With none ready: raw in one go, in 0:20, 9:00, drain 0:15.

| Before the shake | Hands | On the clock |
|---|---|---|
| With a tray ready | 0:25 | **2:10** |
| With none | 0:35 | **9:35** |

Every hour Fry makes trays for the next one. The list says how many went in that hour last Friday, and the cook decides.

**The shake.** The guest picks how the wedges are seasoned. One way ("into the bowl, shake, toss, into the tub"), and a chart whose rows are the choices:

| Choice | Shaker | Shakes for a small tub | For a large tub |
|---|---|---|---|
| Sea salt | white | 1 | 2 |
| Smoked paprika | red | 3 | 4 |
| Rosemary | green | 2 | not set |

An order for a small tub with smoked paprika shows on the Fry screen: "3 shakes, red shaker". A large one with rosemary shows "no figure yet", and the chart asks for it.

**Two set-ups.** "One fryer": fish, chips and wedges, cleaned on Mondays. "Two fryers": number 1 fish only, cleaned on Mondays; number 2 chips and wedges, cleaned on Tuesdays. Harbour picks the first, Mill Road the second. "Filter the oil" is written once and runs for
each fryer from the last to the first, so on a Tuesday the closing list at Mill Road has three lines about fryers and nobody typed any of them: filter 2, filter 1, clean 2.

## 12. The steps

Sizes are minutes of building with tests, browser check and notes, on the scale in `docs/claude/estimates/README.md`; merging comes on top. Each step is one pull request unless it says so, and can be used on its own.

| # | Step | What the owner gets | Size | Areas | Leans on |
|---|---|---|---|---|---|
| **0** | **When guests arrived, sat down and left** (built 2 Jan 2027, migration 454) | Real table times, kept from the day it ships. Every month without them is lost | 20 to 35 | bookings | nothing |
| | *The book* | | | | |
| **1** | **The steps of a recipe** (built 1 Jan 2027) | The group's stations, and each recipe's steps with hands and clock, on one page; processes of the group's own; Pepper reads, writes and changes them | 60 to 85; 90 to 130 with Pepper | work (new), pepper | recipes |
| **2** | **On the phone and on paper, with pictures** (built 2 Jan 2027, migration 455) | Staff open their station's page and read the steps; a stopwatch fills in times nobody knows; a card to print | 40 to 75 | work, shell | 1 |
| **3** | **Pepper's first draft** (its typed-method part came with step 1; built 2 Jan 2027) | A button that drafts many recipes in one go | 10 to 20 | work, pepper | 1 |
| **4** | **Charts: one way for many products** | First: "fried from frozen" once, then a grid of figures, with products, choices or sizes as rows; a part made ahead and its long way. Then: steps get equipment, things to do during a cook, checks by figure or picture, how long a result may wait, and what to do when it goes wrong | 120 to 200, as three | work (a module of its own), core, recipes, menus | 1 |
| **5** | **Publish, a venue's differences, read and signed** | Changes wait until published; staff see and sign what changed | 70 to 120, as two | work | 1, 4 |
| **6** | **A manual's pages, read in** | A few pages at a time, the page beside the draft, every figure confirmed; pages that disagree side by side | 50 to 85 | work, pepper, scene (the page reader made public) | 3, 4 |
| | **Stop: ten recipes and one chart, used for a week** | | | | |
| | *Every day* | | | | |
| **7** | **How long it keeps, and its labels** (built 1 Jan 2027) | Labels for thawed, opened and cut food with the right dates | 50 to 85 | stock | nothing |
| **8** | **Today's prep and thaw list** (built 1 Jan 2027: by weekday; how busy it is and the central kitchen's own figure wait) | Wanted, there, to make, by station and weekday. What is there is typed, or known from labels once step 7 is in; one tap logs it and prints them | 50 to 85 | stock, shell (a source for Today) | 1; thawing, dates and looking ahead need 7 |
| **9** | **Suggested amounts** (built 1 Jan 2027) | How much, from sales and what is there, beside the typed level | 20 to 35 | stock | 8 |
| | **Stop: one kitchen, two weeks** | | | | |
| **10** | **Stations and equipment at each venue** | Which screen, fridge and store each station is, and where the kitchen flow disagrees. Set-ups with numbered equipment, and one list of units | 40 to 75, as two | work, hs (the list of units) | 5 |
| **11** | **Limits in one place, and checks at the right step** | A probe check asked when food is cooked, with what to do if it misses | 100 to 170, as two | hs, work, purchasing, kitchen | 5, 10 |
| **12** | **Opening, closing and the rounds of the day** | Stations' lists with names and times; what comes back every few hours, and once for each fryer; lines that tick themselves. Today's checklists moved over | 80 to 135, as two | work, hs, shell (Today) | 5, 10, decision 4 |
| | *The kitchen* | | | | |
| **13** | **The card on the kitchen screen** | A small Steps key on a dish opens its card, with the figures for what the guest chose. A tap on the dish still marks it done | 60 to 100 | kitchen, till, work | 4, 10 |
| | **Stop: one kitchen, one week. If nobody opens a card, 14 is optional** | | | | |
| **14** | **Planned beside measured** | Which stations take longer than planned (measured time includes waiting for a free cook, and says so). A new dish held right from its first day | 40 to 70, as two | kitchen, reports, work | 4, 10 |
| **15** | **How much to cook ahead** | For the next hour, from the same hour last week or last year and how busy it is; how long each tray may still wait, with a timer where the equipment has none. Counted from order lines, picks in a meal deal included | 60 to 100 | work, forecast, kitchen | 4, 7, 8, 10 |
| | *The whole restaurant* | | | | |
| **16** | **The joined journeys** | One dish from supplier to guest, a station's day, the whole restaurant | 50 to 85 | work | 4, 10 |
| **17** | **Trained for a station, and who stands where** | Who has read, answered and been watched, signed by both. Positions for each shift beside the rota. A warning there, never a block | 60 to 100 | work, rota | 5 |
| **18** | **Where time is lost, and who is needed** | Lost time by station; people by station and hour | 70 to 120, as two | reports, forecast, work | 14, some weeks of times |
| **19** | **The live restaurant's cooks** | People do the real steps at the real equipment, and dishes move through the picture | 100 to 180, as three | scene, work | 10, 16 |

In all about 1,160 to 1,980 minutes of building, so 19 to 33 hours, spread over the stops. Merging adds 20 to 35 minutes for each of about 30 pull requests: another 10 to 18 hours, mostly waiting for checks.

**The shortest way to something a kitchen uses every day** is steps 1, 7 and 8. Without 7 it is a prep list only: wanted, counted, to make.

**Side by side.** Steps 1 to 6 (work), 7 to 9 (stock, with 8 after 1) and 0 (bookings) don't touch each other's files and can run as three sessions. Step 10 comes before 11 and 12: the map says which screen asks, and which fryers there are. Steps 13 and 14 both change `kitchenSvc.js`, so never at once. Branches with a migration
merge one at a time.

**Small pull requests that go first**: step 6, the store designer's page reader made public (scene); step 8, a source in `SOURCES` with its area (`api/src/services/opsToday.js`, shell); step 10, more kinds of unit in `fs_equipment` and the mark that says whether one is asked for readings, in health and safety status, Today, the readings screen, Pepper and reports (hs); step 13, a cards route in `posApi.js` (till) and an option's id kept on a kitchen order (`kitchenMods()`, `onlineMods()` and `kitchenSvc.js`; kitchen);
step 19, `shared/scene/things.js` public and a `station` on a plan item (scene). A picture scope for steps isn't needed while the module is `recipes`. Nothing goes before steps 0, 1 and 7.

### 12.1 Step 1, as built

Built on 1 Jan 2027 (migration 444). What changed against the description below:

- **Processes of the group's own** (a name and no recipe) came in: `work_processes.recipe_id` may be empty, one of the two is always there. Routes `/api/work/own`.
- **Pepper** came in (`api/src/ai/tools/work.js`): find, read, write, change, stations, delete, each change on a card with Undo. Always a draft, and a time nobody said stays empty.
- **No `is_active` on stations.** A station that steps use can't be taken away; one that nothing uses can.
- **Fourteen kinds of work**: "Clean" and "Something else" were missing.
- **Steps are numbered through all parts**, so that the page, the clock and Pepper mean the same step.
- `normaliseDoc()` became `docShape()` (what makes it no process) and the API's body, which refuses what it doesn't know.

The description it was built from:

**What the owner gets.** A page beside Recipes. They name their stations once. They pick a recipe and write its steps in parts, each with a station, a time for hands and a time for waiting. The page says how long it takes, how much of
that is work, what each station does, and which ingredients no step uses yet. View reads; Manage changes.

**Not in it**: charts, ingredients' and guests' processes, publish, a venue's map, kitchen screens, checks, waits, labels, pictures, the phone, print, reports.

| Part | What |
|---|---|
| Migration | `NNN_work_recipe_steps.sql`, one more than the highest on `main` that day. The menu link in the shape of `migrations/440_display_customer_displays.sql` |
| `work_stations` | `id, tenant_id, name (1 to 60, one of each name), type (door, store, work, hold, pass, service), colour, sort_order, updated_at, updated_by`. RLS enabled and forced, `venue_policy('work_stations', 'shared')` |
| `work_processes` | `id, tenant_id, recipe_id (cascade, one a recipe), doc jsonb, status draft or live, version uuid, created and updated stamps`. The same policy. Another kind of process later drops the NOT NULL. Neither table has a `venue_id`, so no `practice_policy()` |
| Module | `recipes`; no new one |
| Routes, `/api/work` | `api/src/routes/work.js`, registered in `api/src/areas/work.js`. `GET /stations` View. `PUT /stations` Manage: the whole list with ids; 409 naming the recipes when one in use is left out. `GET /` View: every recipe with its parts, hands and clock. `GET /recipes/:recipeId` View: its lines, steps, the stations, the typed method. `PUT /recipes/:recipeId` Manage: `{ doc, status, version }`, 409 when stale. `DELETE /recipes/:recipeId` Manage |
| The document | A part has `id, name, together`; a step has `id, kind, station_id, words, hands_secs, wait_secs, takes`. Both times may be empty (`null`): they count as 0 in a sum that says "at least", are drawn as a short dashed block, and never stop live. **Any other field is refused** (4.2's first example is tested without them; the second waits for step 4). `takes` is read through `nowItem()`. A variation of a recipe shows its head recipe's steps, read only, until it has its own |
| Draft or live | Only a mark that someone has checked it: the page shows a draft as one. `docProblems()` stop live, never a draft. Step 5 replaces it with publishing |
| Venue access | The reads `open`; the changes `group` (`api/src/venueAccess/work.js`, and its line in `files.js`) |
| Ids checked | `recipeId`, every `station_id`, every `takes` key, all the tenant's. The sweep doesn't look inside JSON, so a test of its own |
| Service | `api/src/services/workSvc.js`: `loadWork()`, `loadWorks()`, `saveWork()`. **Every reader goes through these from the first day**, so releases can go in behind them at step 5 |
| Shared rules | `shared/work/steps.js`: `STEP_KINDS`, `docShape()`, `docProblems()`, `timesOf()`, `clockOf()`, `moveStep()`, `movePart()`, `linesLeftOut()`. Up to 4 hours, times are typed and shown with `parsePrepTime()` and `prepTimeText()` (`shared/pos/kitchen.js`; a bare number is minutes, ten seconds is 0:10). A longer wait has a number and a unit, hours or days. At most 12 parts, 60 steps, a wait of 7 days. No name `process` for a variable |
| Page | `admin/src/pages/HowWeWork.jsx`, `admin/src/components/work/` (Steps, StepPanel, Clock, Stations); `admin/src/routes/work.jsx`, lazy; `shared/nav/work.js` with its line in `shared/nav/index.js`; section Stock, order 22, `/how-we-work`. The new link is also added by hand in `api/test/nav-default.test.mjs`, which builds the menu again from every migration and fails without it |
| At 1015 px | The list about 390 px, the panel the rest; under 820 px the panel is a `Drawer`. Fold the parts. Up, Down and the Station list do what a drag does. A part cuts off what is dragged out of it, so a `DragOverlay`. The grip is `touch-none` with `kit-ok: a grip` |
| Tests | `shared/test/work-steps.test.mjs` on the example in section 11, held as data in `shared/test/data/lantern-street.mjs` with its answers. `api/test/work-recipe-steps.test.mjs`: a save, a time left empty, a stale version, a station in use, a recipe saved again (its lines have new ids and the steps still hold), View refused a change |
| Around it | The fixture `api/test/support/fixtures/work.mjs` (after recipes), `areas.json`, `docs/claude/areas/work.md` with history and outstanding, CLAUDE.md's row, two lines in `venueTables.js`, `api/src/reports/catalogue/work.js` with only a decision (as `scene.js`) and its line in `files.js`, Help and Docs sections, the change and the estimate |

Pull request title: `How we work: the steps of a recipe (new area work; api/src/config, api/src/venueAccess/files.js, shared/nav, areas.json, CLAUDE.md)`.

**Then try it on a real tablet with a finger.** No sortable page with two levels has been tried that way here.

### 12.2 Step 0 in short

A time beside each booking status: `arrived_at`, `seated_at`, `left_at`, kept by one trigger (before an insert, or an update of `status`), as migration 391 keeps `cancelled_at`. So it doesn't matter who writes the status: the status route and the walk-in in
`api/src/routes/bookings.js`, or a cancellation. Bookings made as test data (`is_generated`) are left alone. Going back to an earlier status clears the later times and keeps the earlier ones; a status come back to within ten minutes keeps its first time. The bookings report gets real length beside planned length. No new tap for anyone. Tying a booking to its bill is a later piece.

**As built** (2 Jan 2027): a time is kept only from three hours before the booking to three after it, so a list tidied the next morning gives none; the planned length is the one they sat down with, as staff stretch bookings during service; cancelled and no-show clear the times.

### 12.3 One set of examples for every step

`shared/test/data/lantern-street.mjs`: the group, three venues, their kitchen flows, the recipes of section 11 and the answers, as plain data. The shared tests read it, the API tests and the browser check write it through the API, and Pepper's evaluation tasks set up from
it. It is not the sweep's fixture, which stays two small rows of its own.

### 12.4 Step 2 as built

Built on 2 Jan 2027 (migration 455). The owner's yes was for: on the phone, staff open a dish or a job and follow its steps; on paper, the same steps for the wall or a folder; a photo on a step, added or changed on the page or by asking Pepper.

- **A step has one picture** (`picture`, the address of one in Media). An "assemble" step is not a build card with a tool for each thing yet (4.2): it has its picture and what goes in, with the recipe's amounts.
- **A station has its page** (4.9): what it is for, a picture, its kit, always and never, on `work_stations.page`; its dishes and jobs are gathered. A tool's colour is a word in its name. Charts, rounds and lists join it when they exist.
- **The phone** opens by station, dish or job and shows one step at a time. Whoever has Manage on Recipes times a step or takes its photo there; the stopwatch runs on while the next steps are read, as waits do.
- **Paper** is one A4 sheet layout for a process and one for a station, drawn in the browser.
- **Pepper** reads and writes the station's page (`station_page`, `change_station_page`) and puts a picture from the chat or from Media on a step or a page.
- Left out: what to do in an emergency and the phone without internet (outstanding 885), a countdown for a wait, printing from the phone.

### 12.5 Step 3 as built

Built on 2 Jan 2027 (no migration), on the owner's "Build step 3".

- **Draft them**, on How we work: the recipes with no steps and something to go on, those with a typed method ticked. One with only ingredients can be ticked too, and says that it would be a guess.
- **One model call a recipe**, three at a time, up to 40 in one go, from the method, the ingredients and the stations as refs (section 9). Nothing is saved until the person has looked and keeps it, and then as a draft.
- **Times and figures are held to the method by code**: a time needs the method's own words that say it, or it stays empty; a time, a temperature or a count in a step that the method doesn't have is pointed at and that draft isn't ticked. Code reads the method for this (`workSaid.js`).
- In the chat Pepper writes one recipe a card, as before, and gives the link to the page for many.

## 13. Left out

- A general workflow engine, and BPMN as something to draw or export.
- Drawing with wires. Loops in a process.
- Taps for put away, taken from the shelf, moved to the line, or for each step in service. Nobody will do it.
- Stock moved by steps. Sales and batches take it off, as now; a step that did it too would count it twice.
- Stock on hand per fridge (decision D4).
- The kitchen flow made from processes (section 5).
- **The simulator taking its times from processes**, unless asked. It is there to check Macaroonie from the outside with a record of its own (`docs/SIMULATOR.md`). If wanted, it asks through the API like a device.
- A forecast of dishes by hour before step 18. Step 15 shows what went in the same hour last week or last year, which is a fact and not a forecast.
- **Judging a condition** ("with more than 30 pieces"): it is shown in words. Rules that act on conditions are Pepper's rules.
- A step that loops. "Check again" is an answer of the check.
- A sample rule ("one in ten of a bag may be too small") as a sum: it is words beside the picture.
- Reading a whole manual in one go, until a background reader exists.
- Steps inside recipe packs between groups, translations of steps, videos: each when asked.

## 14. How others do it

From `docs/process-flows-research/report.md`, which has the sources. The researchers couldn't open pages and worked from search results, so nothing here is quoted as fact without a look at the source.

- **Kitchen screens route by rule and time by item.** None found joins a recipe's step to a station, a timer or a tap, and none sets the planned time beside the measured one.
- **Recipe software has ingredients and no stations.** The method is text; sites differ by copying, and copies drift.
- **Factories solved the sharing**: a general way, a site's version, and what is really done that day, with the real equipment named late (ISA-88, ISA-95). Those three levels are used here; the rest of the standards is more than a kitchen needs.
- **Of drawing notations people use a small part.** For someone who isn't technical a structured list does better than free wiring, though nobody has measured it properly.
- **Food safety rules already ask for the drawing**: a flow diagram of each kind of process, walked and confirmed on site. A process can serve as it.
- **Labels count from the moment of printing**, by the state of the food. That is copied here.
- **AI drafts read well and get conditions wrong.** They invent steps, drop the "if missed" and lean on what they know. So: every figure confirmed beside its source, and nothing live until published.
- **What nobody has**: one description that gives the card, the list, the label, the check and the report. That is the reason to build it.

## 15. How this plan was made, and how far to trust it

- Ten readers went through the code, an area each. 61 facts the plan rests on were given to three others to refute: 44 held as written, 17 were made more exact, none was wrong.
- Three reviewers attacked the first design. One put fourteen typical processes of a franchise kitchen on it: one fitted, four with strain, nine had a main fact with no home. Charts, levels, keeps, what starts a process, outcomes and the layer for an allergy
  order come from that. One held it against this repository's rules: planned times last, what a release freezes, nothing pointing at recipe lines. One worked out how it can be built: the list in place of the lane board, and the order of steps.
- A last reader, who had no part in it, then checked the written plan against itself and the code. It found the time rule wrong for the way kitchen screens really work, and about twenty smaller faults. They are put right here.
- **Then a real kitchen's documents were put on the plan**, for the owner alone. Nothing of them is in this repository. They hold 53 processes and forms. 18 fitted as planned, 26 fitted after a change to the plan, 4 are things
  Macaroonie already has and 5 stay pages to read. The changes: things made ahead with a long way for when there are none; choices and sizes as rows of a chart; things to do during a cook; empty times and figures; numbered equipment and
  set-ups; rounds through the day; lines of a list ticked by the job; ranges and pictures as checks, and the limit's own answer; a page for each station; food that keeps its date in a new container; pages that disagree. A few of the processes were
  written in the format of 4.2 and run through its rules, which is how the empty times and the 0.7 of a spoon came to light. Another reader then attacked the changed plan and found fifteen
  faults, all put right here: the prep list needs the labels step for thawing and dates, and a unit in the food safety list is asked for readings whether it is a fridge or not.
- On the design as it is now, the first fourteen:

| Kind of process | Carried by | Still awkward |
|---|---|---|
| Thaw over a day or two | a shared way, keeps, levels, labels | emergency thaw is words |
| Fried to order in baskets | steps, things to do during a cook, equipment with its load, a check on the first of a session | one fryer kept for one product is words until step 10 |
| Cooked ahead and held hot | a product of its own, the dish that takes it, the long way when there is none; levels, `waits`, a timer | whether any is left is known from step 15 on |
| A sauce made daily, then potted | a prep process, keeps by state | pots with a shorter date than their tub: a second state of the same prep |
| Produce washed and cut | a prep process, a check of strength | |
| Fryer oil filtered and tested | a process for each fryer, in order; a check by eye with three outcomes | |
| A delivery with a line refused | the booking-in screen that exists | that screen takes one reading for all chilled lines |
| Opening and closing a station | step 12, with lines ticked by the job | until then the checklist |
| A dish from three stations | parts together | |
| An allergy order | the layer | a named hand-over is a check of its own kind |
| A delivery order packed and sealed | a service process by order type, the packing tick | the cost of bags and seals |
| Two courses at a table | a service process; courses stay the till's | times by party size |
| Sent back or made again | outcomes; `kitchen.remake` | |
| Runs out in service | the walk up from a prep to its dishes, and off sale | an option can't be taken off sale by itself |

- **Not known**: whether staff open a card in service; how good "what is ready" is when nobody taps the last tub; how the list feels under a finger; how long the hands' part of each step takes in a real kitchen, which no manual says and a stopwatch must fill; whether a cook believes "the same hour last week" more than their own eye.
- **Skills used**: deep research and PDF reading (Anthropic's), `macaroonie-feature-step` for the order of work, `frontend-design` for words, private pages for the pictures. Nothing was installed: what was on offer from other publishers added nothing, and one of
  them sends drawings to an outside service.

### 15.1 Notes in this repository found out of date

Found on the way and not changed here: `docs/POS.md` 9.3 (the hub and item cook times are built); `docs/claude/outstanding/till.md` line 20 and item 24 (kitchen screens and card machines are built); `docs/INVENTORY.md` section 3 (describes 26 Nov, before sales took stock off) and its `shelf_life_days`
(never built); `docs/FORECAST.md` 10.2 (the supplier order link is built); CLAUDE.md's stock row ("waste and transfers next": both are built); outstanding scene 781 (picking several and tracing a drawing are built).
