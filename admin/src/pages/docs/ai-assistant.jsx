// src/pages/docs/ai-assistant.jsx
// The Docs page's "Pepper (AI assistant) & MCP" section. Docs.jsx gathers every file in this
// folder (except parts.jsx) and shows them by order, then id.
import { H2, H3, P, Mono, Code, DataTable } from './parts.jsx'

export const id = 'ai-assistant'
export const label = 'Pepper (AI assistant) & MCP'
export const order = 340

export function Section() {
  return (
    <section id="ai-assistant" data-doc="">
      <H2>Pepper (AI assistant) &amp; MCP</H2>
      <P>
        Booking by chat started with migration 148; the staff side is now{' '}
        <strong>Pepper</strong>, with tools for every area of the app (migration 173 renamed
        the nav link and moved the module into its own group). The name is one constant,{' '}
        <Mono>ASSISTANT_NAME</Mono> in <Mono>shared/assistant.js</Mono>, used by the staff
        prompt, the MCP server metadata and messages, and the admin (the bar&apos;s button, drawer,
        Pepper page, phone tile, shortcut). The guest chat and guest connector stay neutral
        ("the booking assistant on the website of ..."). What the tools don&apos;t reach, page by page, is in What
        Pepper can&apos;t do yet, the next section. One tool layer, <Mono>api/src/ai/tools</Mono>, serves
        four front ends, each a <Mono>channel</Mono>:
      </P>
      <DataTable
        head={['Channel', 'Entry point', 'Who / scope', 'Model']}
        rows={[
          ['staff_chat', 'POST /api/ai/chat (Ask Pepper drawer, /ai page, /mobile/assistant)', 'A logged-in staff member, their tenant', 'Ours (Claude, platform pays)'],
          ['staff_mcp', 'POST /mcp/staff/:tenantSlug (routes/mcp.js)', 'Bearer access token (mcp_..., expires; can be read only) or Auth0 JWT, one tenant. Lists only the tools the person can use: toolAllowed() in tools/index.js (the tool\'s own needs level on one of the area\'s SECTION_MODULES, else View for a reading tool and Manage for a change tool, via permissionLevels() in auth.js), and for a read-only token no change tools (a call to one is refused). A platform-only tool (the Backlog tools) is listed and run only for a platform admin in person: staffToolsFor() leaves it out for anyone else, so a call to one by name is Unknown tool', 'The client\'s own AI app'],
          ['guest_chat', 'POST /ai-api/chat (website ai_chat block, routes/aiApi.js)', 'A guest on one tenant\'s site', 'Ours'],
          ['guest_mcp', 'POST /mcp (routes/mcp.js)', 'Anyone, every tenant with guest_mcp_enabled', 'The guest\'s own AI app'],
        ]}
      />
      <H3>Tools</H3>
      <P>
        <Mono>tools/guest.js</Mono>: find_restaurants, get_restaurant (includes today's date at
        the venue; <Mono>opening_hours</Mono> is the usual week and <Mono>other_days</Mono> the days in the next
        90 that are closed or have other hours, from <Mono>specialDayHours()</Mono> in{' '}
        <Mono>services/openDays.js</Mono>, days in a row together, an exception&apos;s name left out), find_dishes (the menu, below), check_availability, hold_table, confirm_booking, release_hold,
        request_booking_code, verify_booking_code, get_booking, change_booking, cancel_booking.{' '}
        <Mono>tools/staff.js</Mono>: list_venues, find_bookings, get_booking, day_overview,
        check_availability, create_booking, change_booking, set_booking_status,
        update_guest_details, add_booking_note. <Mono>tools/tables.js</Mono>: free_tables, seat_walk_in,
        change_booking_length, move_to_table (Tables, below). <Mono>tools/loyalty.js</Mono>: loyalty_member, loyalty_programme and what staff do for a member.{' '}
        <Mono>tools/devices.js</Mono>: devices_status.{' '}
        <Mono>tools/hs.js</Mono> (staff, health &amp; safety): hs_status, food_safety_day,
        log_temperature, log_hold_check, log_cooking_check, log_delivery, add_corrective_action,
        checklists_due, get_checklist, tick_checklist, list_hs_actions, add_hs_action,
        complete_hs_action. <Mono>tools/purchasing.js</Mono> (staff, purchasing): 5 reads and 17
        change tools, below. <Mono>tools/menus.js</Mono> (staff, menus): 3 reads and 9 change
        tools, below. <Mono>pickByName()</Mono> (id, exact, starts with, contains, every
        word; ambiguous asks, at most 20 choices listed) is in <Mono>tools/util.js</Mono>, shared by
        the staff tools. The other areas are in <Mono>tools/rota.js</Mono>,{' '}
        <Mono>cash.js</Mono>, <Mono>orders.js</Mono>, <Mono>venue.js</Mono>,{' '}
        <Mono>site.js</Mono> and <Mono>general.js</Mono> (below), <Mono>localInfo.js</Mono>,{' '}
        <Mono>locations.js</Mono> and <Mono>reports.js</Mono> (in their own sections). A tool is{' '}
        <Mono>{'{ name, section, title, description, activity, core, open, input (Zod), run(ctx, input), readOnly, confirm, destructive, needs, describe() }'}</Mono>{' '}
        (<Mono>tools/index.js</Mono>); the Zod schema goes to the model and MCP clients as JSON
        Schema via zod-to-json-schema. <Mono>activity</Mono> is the line the chat shows for a
        call (&quot;Looked at the rota&quot;; <Mono>ACTIVITY</Mono> in <Mono>chat.js</Mono> is
        built from it).
      </P>
      <P>
        A call from the model or an AI app goes through <Mono>calledWith()</Mono> (1 Jan 2027): a field the
        tool&apos;s JSON Schema has no place for, at any depth, is refused by name with the fields there are (422), and
        nothing runs. Zod alone drops it without a word. A tool that only draws (<Mono>drawing: true</Mono>: tables, charts, diagrams, decks) still leaves it out. What the app itself puts together (a card&apos;s pin, a card
        edited by the person, a rule&apos;s action) goes straight to <Mono>parseInput()</Mono>.
      </P>
      <P>
        <Mono>tools/index.js</Mono> gathers the staff tools from the folder (22 Nov 2026): every
        file that exports <Mono>tools</Mono> (<Mono>util.js</Mono>, without it, is a helper),
        sorted by its <Mono>order</Mono> export, then file name. Each file also exports{' '}
        <Mono>sections</Mono> (the areas it adds:{' '}
        <Mono>{'{ key: { label, modules } }'}</Mono>, or{' '}
        <Mono>{'{ label, open: true }'}</Mono> for an area anyone with Pepper can use, or{' '}
        <Mono>{'{ label, platform: true }'}</Mono> for an area only platform admins get: see
        Staff: platform-only tools, below),{' '}
        <Mono>promptLines</Mono> (its lines in the prompt&apos;s list of what Pepper can do) and{' '}
        <Mono>promptNotes</Mono> (its paragraphs on how to use them). From them the registry
        builds <Mono>SECTIONS</Mono>, <Mono>SECTION_MODULES</Mono>, <Mono>CORE_TOOLS</Mono>,{' '}
        <Mono>TOOL_MODULE_KEYS</Mono>, <Mono>PROMPT_LINES</Mono> and <Mono>PROMPT_NOTES</Mono>;{' '}
        <Mono>prompts.js</Mono> joins the lines in that order, so the cached system prompt
        changes only when a tool file does. A tool file never imports{' '}
        <Mono>tools/index.js</Mono>, <Mono>chat.js</Mono> or <Mono>prompts.js</Mono>: the
        registry is built while it loads. The tool files are listed by name in{' '}
        <Mono>tools/files.js</Mono> (a folder read at load time deadlocked against the report
        catalogue), and a test fails when one is missing.
      </P>
      <P>
        <Mono>section</Mono> is the area (<Mono>SECTIONS</Mono>:
        general, bookings, customers, venue, hs, rota, cash, orders, till, menus, purchasing,
        website, local_info, reports, locations, support). A tool that doesn&apos;t set it takes
        its file&apos;s only area. The registry throws at start-up on a staff tool without a known
        section, an area two files add, two staff tools with one name, a tool file without an
        order, or no core tool, so a mistake fails the deploy instead of a chat. The tools marked{' '}
        <Mono>core: true</Mono> (<Mono>CORE_TOOLS</Mono>: list_venues, find_bookings,
        day_overview, check_availability, hs_status, whos_working, open_page, how_do_i,
        day_briefing) are loaded in
        every staff chat request; the rest are found with tool search (The chat loop, below).
        Over MCP every tool is listed in full.
      </P>
      <P>
        Helpers in <Mono>tools/util.js</Mono> for the newer tools: <Mono>VenueText</Mono> +{' '}
        <Mono>venueFor()</Mono> (a venue by name or id, or the only venue; several and none
        named is a 422 listing them), <Mono>venueToday()</Mono>, <Mono>addDays()</Mono>,{' '}
        <Mono>mondayOf()</Mono>, <Mono>shortDate()</Mono> ("Fri 12 Oct"),{' '}
        <Mono>money()</Mono> / <Mono>pence()</Mono>, <Mono>plural()</Mono> and{' '}
        <Mono>audited(ctx, tool, input, fn)</Mono> (runs a change and writes its{' '}
        <Mono>ai_actions</Mono> row, failure included). <Mono>requireStaffPermission()</Mono>{' '}
        (<Mono>context.js</Mono>) words a refusal per module (<Mono>DENIED</Mono>, falling back
        to the module label from <Mono>config/modules.js</Mono>), e.g. "You don&apos;t have
        permission to see rota pay".
      </P>
      <P>
        Staff tools never write bookings with their own SQL when an admin route does the job:
        they call the route in-process with <Mono>callApi()</Mono> (<Mono>app.inject</Mono>, the
        caller's own Authorization header plus <Mono>X-Tenant-Id</Mono>), so role checks, RLS,
        emails and timeline pushes are the admin portal's. Each tool also checks{' '}
        <Mono>permissionLevel(req, 'bookings')</Mono> (view to read, manage to change), so custom
        roles apply. Reads are direct SQL with an explicit <Mono>tenant_id</Mono> filter. Guest
        tools call the public <Mono>/widget-api</Mono> the same way (slots, hold, confirm), so an
        AI booking follows the booking widget's rules. Moving a booking (both audiences) is{' '}
        <Mono>rescheduleBooking()</Mono> in <Mono>services/guestBookingSvc.js</Mono>, shared with
        the guest manage page: party size, cutoff (guests only), the slot grid, keep the table
        if it still fits else <Mono>allocateBestFit</Mono> with no displacement.
      </P>
      <P>
        In-process calls carry <Mono>x-maca-internal: INTERNAL_CALL_SECRET</Mono> (random per
        process, <Mono>middleware/auth.js</Mono>). It lets an access token through on the admin
        API (tokens are refused there otherwise) and keeps the calls out of the global rate limit
        (<Mono>allowList</Mono> in app.js).
      </P>
      <H3>Staff: booking past the usual limits</H3>
      <P>
        <Mono>create_booking</Mono> and <Mono>change_booking</Mono> take{' '}
        <Mono>override_limits</Mono>, and staff party sizes go up to 300 (<Mono>StaffPartySize</Mono>;
        guests stay at 50). Since BK2 (11 Dec 2026) the limits are every guest limit, worded by{' '}
        <Mono>bookingLimits()</Mono> and read through the staff routes, never worded in the tool: a new
        booking asks <Mono>GET /api/bookings/limits</Mono>, the free times come from the staff grid{' '}
        <Mono>GET /api/bookings/slots?moves=false</Mono> (a free time is a row with a free place and no{' '}
        <Mono>limits</Mono>), and a move gets them from <Mono>rescheduleBooking()</Mono> with{' '}
        <Mono>staff: true</Mono> (a 409 <Mono>code: 'limits'</Mono> with the lines joined). The lines
        are party size, covers, booking times, blocked times, doors close, cutoff (a started time too),
        the booking window and a closed day; the three old "use the timeline" refusals are lines now.
        Without the flag the tool refuses with a ToolError that names the limits and says to call
        again with <Mono>override_limits: true</Mono>, so the model asks first. With it, the card gets{' '}
        <Mono>warningTitle</Mono> + <Mono>warnings</Mono> (an amber box in <Mono>ActionCard</Mono>) and
        the audit row's result carries <Mono>overridden_limits</Mono>. A table in use is never taken.
        <Mono> check_availability</Mono> adds <Mono>past_limits</Mono>: up to 12 times still ahead with a
        free place and lines, each <Mono>{'{ time, limits }'}</Mono>. <Mono>update_guest_details</Mono>{' '}
        with a new email sends <Mono>send_confirmation: true</Mono>, and its card says the confirmation
        is emailed to the new address when the booking can be emailed: <Mono>isNewEmail()</Mono> and{' '}
        <Mono>canEmailGuest()</Mono> from <Mono>shared/bookingEmail.js</Mono>, the rule the route itself
        applies.
      </P>
      <DataTable
        head={['', 'New booking (newBookingPlan() in tools/staff.js)', 'Move (rescheduleBooking(..., { staff, overrideLimits }))']}
        rows={[
          ['Inside the limits', 'The staff hold + confirm on the free place from the staff grid', 'Unchanged'],
          ['Past a limit, a free place at the time', 'The staff hold + confirm on that place (staff holds check no guest limit); the plan carries the place\'s name (table label or combination name), so the card\'s Table line names the table the hold takes', 'No refusal for any line; keeps the table if it fits ignoring its minimum, else allocateBestFit({ ignoreMinCovers })'],
          ['Past a limit, no free place', 'POST /api/bookings/admin-override { venue_id, date, time (the venue\'s wall clock), covers, table_ids } with table_ids from allocateBestFit({ ignoreMinCovers: true }) (a combination sends its member tables)', 'allocateBestFit({ ignoreMinCovers })'],
          ['No free table fits', 'table_ids: [] → the Unallocated row', 'ensureUnallocatedTable() → the Unallocated row'],
          ['Tables named (tables), or no_table', 'placeFor() in tools/tableFloor.js, then admin-override with table_ids and only_if_free', 'Not here: move_to_table'],
          ['Still refused', 'Within the limits with no free table (409 with the nearest free times): a table in use is never taken', '409 No tables available for the new time'],
        ]}
      />
      <P>
        The card is built from the same code as the run: <Mono>describe()</Mono> calls{' '}
        <Mono>newBookingPlan()</Mono>, and for a move <Mono>rescheduleBooking()</Mono> with{' '}
        <Mono>dryRun: true</Mono> (every check, no UPDATE, returns{' '}
        <Mono>{'{ limits, unallocated, table }'}</Mono>). <Mono>overrideLimits</Mono> only takes
        effect with <Mono>staff: true</Mono>; the guest manage page and guest tools never pass
        it. <Mono>ensureUnallocatedTable()</Mono> (<Mono>occupancySvc.js</Mono>) finds or makes
        the venue's Unallocated row; <Mono>admin-override</Mono> now uses it (it used to 422
        when the row didn't exist) and checks that <Mono>venue_id</Mono> and{' '}
        <Mono>table_ids</Mono> belong to the caller's tenant. A slot with no covers limit (
        <Mono>available_covers</Mono> NULL) no longer fails a move.
      </P>
      <H3>Staff: one thing in full</H3>
      <DataTable
        head={['Tool', 'Permission', 'Route', 'Notes']}
        rows={[
          ['online_order (tools/orders.js)', 'web_orders view', 'GET /api/orders/:id', 'Words from shared/orderWords.js, the orders board\'s own'],
          ['voucher_details (tools/vouchers.js)', 'vouchers view', 'GET /api/vouchers/:id, /history, /emails', 'emailStateWords() in shared/vouchers.js, shared with the drawer. Emails as hints; words that hold a code are left out (codeInText())'],
          ['change_recipe (tools/recipeChanges.js)', 'recipes manage', 'GET and PUT /api/recipes/:recipeId, POST /api/recipes/preview for the cost', 'Reversible. The whole recipe goes back with the change in it; the card pins a stamp of it'],
          ['set_recipe_live', 'recipes manage', 'PUT /api/recipes/:recipeId, GET .../left-out', 'Consequential and chatOnly: a sign-off, so run() goes live only with the card\'s stamp. One at a time, the whole recipe on the card'],
          ['kitchen_now (tools/kitchenNow.js)', 'pos_setup view', 'kitchenConfigNow() and kitchenSync(), as the screens get them', 'stationTickets(), ageTone(), onOrderCounts(), laterOrders(), readyOrders() in shared/pos/kitchen.js'],
          ['switch_station', 'pos_setup manage', 'PATCH /api/pos/kds-stations/:id', 'The whole station goes back with is_active changed. waysWith(): flowChanges(flow, flow, setup, then) with the station off, pinned by a stamp; itemWhere() for the dishes on its screen now; refused when no dish would reach any station. run() answers with dishes_that_go_another_way and to_look_at, for a connected app with no card. Undo switches it back, unless dishes would show nowhere that had a screen before'],
          ['print_ticket_again', 'pos_setup manage, pos_reports view', 'GET /api/pos/venues/:venueId/print-jobs?lost=true, POST /api/pos/print-jobs/:id/again', 'Failed or cancelled tickets of the last 24 hours, never a drawer job; the card pins their ids and runs out after 15 minutes. With no card, kitchen tickets over 15 minutes old need old_too'],
          ['done_by_pepper / waiting_for_me (tools/done.js)', 'ai_assistant view / anyone', 'GET /api/ai/done, GET /api/ai/review', 'The pages\' own answers, each part by its own access'],
          ['venues_ranked (tools/done.js)', 'venues manage', 'GET /api/ops/sites', 'services/sites.js, as Home shows it. By venue, never by person'],
          ['loyalty_member (tools/loyalty.js)', 'loyalty_members view', 'GET /api/loyalty/members?q=, /members/:id', 'Words from shared/loyaltyWords.js, which take a time zone for the API. More than one match: a list to choose from'],
          ['loyalty_programme', 'loyalty view', 'GET /api/loyalty/programme', 'Rules, rewards, stamp cards, joining words (signupWords()) and toSortOut()'],
          ['change_points / give_reward', 'loyalty_members manage', 'POST /api/loyalty/members/:id/adjust, .../rewards', 'Reversible: Undo posts the opposite points, or deletes the reward. Both pin the member by number'],
          ['take_back_reward / add_loyalty_member', 'loyalty_members manage', 'DELETE .../rewards/:rid, POST /api/loyalty/members', 'Consequential. add_loyalty_member refuses with the joining words until agreed is true; an account only is joined'],
          ['update_loyalty_member', 'loyalty_members manage', 'PATCH /api/loyalty/members/:id', 'Destructive (typed surname): a person\'s details. Tags go in as added and removed, the route takes the whole list'],
          ['devices_status (tools/devices.js)', 'pos_setup or screens view', 'GET /api/tech-board/venues/:id, /api/status/light', 'techTiles() and techModel() (shared/techBoard.js) said by shared/deviceWords.js. No venue: a line each, at most 20; device: one in full (tileFacts())'],
        ]}
      />
      <H3>Staff: tables</H3>
      <P>
        <Mono>tools/tables.js</Mono> calls the Timeline&apos;s and the phone&apos;s own routes. Who has which table is{' '}
        <Mono>shared/bookingTables.js</Mono> (<Mono>busyTables()</Mono>, <Mono>freeUntil()</Mono>,{' '}
        <Mono>tableClashes()</Mono>, <Mono>pickerLines()</Mono>, <Mono>walkInNow()</Mono>), the rule of the table pickers
        and the Timeline, read by <Mono>loadFloor()</Mono> in <Mono>tools/tableFloor.js</Mono> from the venue&apos;s tables,
        its combinations and three days of bookings, plus the holds of guests booking online at that moment.{' '}
        <Mono>tablesNamed()</Mono> finds a table by its label, its number (T7, table 7, 7), T1 + T2 or a
        combination&apos;s name.
      </P>
      <DataTable
        head={['Tool', 'Route', 'Notes']}
        rows={[
          ['free_tables', 'GET /bookings (three days), /venues/:v/tables, /combinations, /bookings/limits', 'Read, core. free (with free_until), taken (by, free_until), joined for a party, no_table_yet, and a note when the day is closed or the time blocked'],
          ['seat_walk_in', 'POST /bookings/admin-override', 'walk_in, status seated, only_if_free, duration_mins. No table named: allocateBestFit(), then again with ignoreMinCovers. The card pins the table and the end'],
          ['change_booking_length', 'PATCH /bookings/:id/duration', 'until, minutes or add_minutes; reversible with Undo (refused when the end has been changed since). The card pins the end'],
          ['move_to_table', 'PATCH /bookings/:id/relocate (one table, dry_run then expect_displaced), /tables (several or none)', 'The card names who else moves and pins a stamp of it (seen)'],
        ]}
      />
      <P>
        <Mono>POST /bookings/admin-override</Mono> takes two more fields: <Mono>duration_mins</Mono> (15 to 720, else the
        venue&apos;s usual length) and <Mono>only_if_free</Mono> (409 when the table is taken, where the screens, which
        ask first, take it). <Mono>rescheduleBooking()</Mono> takes <Mono>notify: false</Mono> (change_booking&apos;s{' '}
        <Mono>email_guest: false</Mono>). At a venue that takes deposits create_booking books with none taken and its
        card gives what <Mono>depositAt()</Mono> would ask online. day_overview adds <Mono>double_booked</Mono> and when
        each booking ends; add_booking_note writes the guest&apos;s own notes with <Mono>guests_notes</Mono>.
      </P>
      <H3>Staff: health &amp; safety tools</H3>
      <P>
        <Mono>tools/hs.js</Mono>. Same rules as the booking tools: each tool checks the
        module the admin page uses (<Mono>checklists</Mono>, <Mono>food_safety</Mono>,{' '}
        <Mono>hs_action_log</Mono>; view to read, manage to change) with{' '}
        <Mono>requireStaffPermission()</Mono>; reads go through the admin GET routes or SQL
        with an explicit <Mono>tenant_id</Mono>; every change goes through the admin route with{' '}
        <Mono>callApi()</Mono>, is a confirm tool with a card, and is audited in{' '}
        <Mono>ai_actions</Mono> (<Mono>booking_id</Mono> null).{' '}
        <Mono>hs_status</Mono> calls <Mono>computeHsStatus()</Mono>, moved from{' '}
        <Mono>routes/dashboardTiles.js</Mono> to <Mono>services/hsStatus.js</Mono> so the
        Overview tiles and the assistant share it; it needs view on checklists or food safety and
        shows only the parts the person can see (the overall status only with both).
      </P>
      <DataTable
        head={['Tool', 'Route(s)', 'Notes']}
        rows={[
          ['food_safety_day', 'GET equipment, capture-times, temp-logs, hold-stations, hold-capture-times, holds, cooking-sessions, cooking, deliveries; GET /api/hs-settings', 'Missing checks split into missing (time passed) and later_today; out_of_range_without_action lists reading_ids'],
          ['log_temperature / log_hold_check', 'POST /food-safety/temp-logs | /holds; PATCH .../:id when there is one', 'Unit by name (pickByName); check time named, or today the latest started (pickCheckTime); another day with several times must name one. A check logged before (with no check times, the day\'s one reading, as readingFor() on the page) is PATCHed with what was said, so its action and notes stay. Card shows the reading it replaces, what it keeps and an Out of range box'],
          ['log_cooking_check', 'POST /food-safety/cooking', 'Dish matched against loadCookingPicker() (GET /cooking/items) → menu_item_id or cooking_item_id, else dish_name; session like the Cooking tab\'s sessionForNow'],
          ['log_delivery', 'POST /food-safety/deliveries', ''],
          ['add_corrective_action', 'PATCH /food-safety/temp-logs|holds|cooking|deliveries/:id', 'The reading is loaded with a tenant filter for the card'],
          ['checklists_due / get_checklist', 'GET /checklists/due, /checklists/instance', ''],
          ['tick_checklist', 'GET then PUT /checklists/instance', 'Sends every active task with its new tick and existing note, and the instance notes (the PUT replaces them all); completion still comes from the route'],
          ['list_hs_actions / add_hs_action / complete_hs_action', 'GET, POST /hs-action-log/entries, PATCH .../:id/complete', 'Category by name from GET /hs-action-log/categories'],
        ]}
      />
      <P>
        Dates default to today in the venue's time zone and are always sent to the routes (the
        food safety POSTs would otherwise default to the server's UTC date).
      </P>
      <H3>Staff: purchasing tools</H3>
      <P>
        <Mono>tools/purchasing.js</Mono>. Every read and change goes through the purchasing
        routes with <Mono>callApi()</Mono> (<Mono>/api/inventory</Mono>, <Mono>/api/suppliers</Mono>,{' '}
        <Mono>/api/purchasing</Mono>), so the routes' permission gates and price hiding apply
        unchanged: without <Mono>purchasing_setup</Mono> view the routes strip prices, and the
        tools only print prices the route returned. Direct SQL (each with an explicit{' '}
        <Mono>tenant_id</Mono>) is used only for venues, a PO number to id, suppliers' delivery
        settings for the place-order card (<Mono>supplierInfo()</Mono>: the same{' '}
        <Mono>supplierForVenue()</Mono> + <Mono>nextDeliveryDate()</Mono> as the route) and the
        chat's attachments. Change tools are confirm tools; <Mono>describe()</Mono> and{' '}
        <Mono>run()</Mono> share one plan function each (<Mono>newItemPlan</Mono>,{' '}
        <Mono>priceChangePlan</Mono>, <Mono>planOrder</Mono>, <Mono>receivePlan</Mono>, ...), so the
        card shows what the run does. Every change is audited in <Mono>ai_actions</Mono>.
      </P>
      <DataTable
        head={['Tool', 'Permission', 'Route(s)', 'Notes']}
        rows={[
          ['find_inventory_items', 'setup view', 'GET /inventory/items, /quotes/:id/history', 'Search name, our code, a supplier\'s code or product name (words; an exact code first), category, supplier; venue_id adds ordered_at_venue (chooseQuote); history when 5 or fewer match; a price marked out of stock says until when (out_of_stock). 40 shown'],
          ['list_suppliers', 'setup view', 'GET /suppliers, /suppliers/:id', 'One supplier: venue settings and up to 150 products'],
          ['order_lists', 'either view (a list\'s items: setup view)', 'GET /purchasing/lists, /lists/:id', 'Pars shown in packs of the company-choice quote'],
          ['order_form', 'either view', 'GET /orders?status=draft, GET /orders/:id, POST /orders', 'Opens the venue\'s draft for the list (named, the venue\'s only list, or without_list); makes an empty draft only with purchasing use or more (requireRead()\'s canOrder), like opening the list on the page. Each supplier says its next delivery day and deadline, how orders go, the delivery slot (slotText()), delivery phone and driver instructions for the venue, whether marking sent needs their reference, open_orders (the venue\'s open purchase orders from them, from loadOrder()\'s open_pos) and quick_order (quickOrder() of its lines at fitQty()); items carry supplier_code, and out_of_stock when their price is out of stock for the supplier\'s next delivery (other_choices say so too). Not a confirm tool'],
          ['purchase_orders', 'either view', 'GET /pos, /pos/:id', 'po = order 12, PO-00012, 12 or an id (resolved with a tenant filter); answers and cards say Order 12; status open = to_send,sent; supplier_ref searches the supplier\'s reference (q on GET /pos, part of it is enough); late: true lists only purchase orders running late (lateOrders(): still to send once deadlinePassed() for their day at the venue\'s time, or sent and not booked in after their delivery day, as Today flags them). product_code lists POs with that supplier code on a line (q on GET /pos). Rows carry supplier_ref; one PO in full adds its delivery slot and phone, lines\' supplier_code, quick_order and not_in_quick_order (lines without a code). Also a day_briefing part (orders_running_late)'],
          ['add_inventory_item', 'setup manage', 'POST /categories, /items, /items/:id/quotes', 'Up to 5 prices; base unit from counted_in or the first pack unit; unknown category is made, unknown supplier refused'],
          ['update_inventory_item', 'setup manage', 'PATCH /items/:id', 'Only changed fields are sent; counted_in refused while it has quotes'],
          ['add_supplier_price / update_supplier_price', 'setup manage', 'POST /items/:id/quotes, PATCH /quotes/:id, PUT /quotes/:id/venue-prices', 'A price is item + supplier (+ which: supplier code or pack words); a same-pack duplicate is refused; 20% or bigger price changes warn on the card'],
          ['set_preferred_supplier', 'setup manage', 'PUT /items/:id/preferred', 'venue_id or company; clear: true'],
          ['add_supplier / update_supplier', 'setup manage', 'POST, PATCH /suppliers, PUT /suppliers/:id/venues', 'Days as names; needs_their_reference = ref_required (marking sent needs their reference); a venue setting (account, days, cutoff, days_notice, delivery phone, driver instructions, delivery slot from / to; a slot ending before it starts is refused) is merged into the full PUT list with every other venue sent back whole by venueSettings() (the route replaces all)'],
          ['create_order_list / update_order_list / set_pars', 'setup manage', 'POST, PATCH /lists, PUT /lists/:id/venues|items|pars', 'Items by name or code, every unknown name in one error; pars in packs (company-choice quote) or g/kg/ml/cl/l/each, stored in base units'],
          ['import_price_list', 'setup manage', 'POST /inventory/import (dry_run on the card)', 'rows (up to 100 per call, read by the model from a PDF, photo or email; a longer list is one call and one card per 100) become a CSV with the template headings; attached_file is a text/CSV ai_attachments row of this conversation and this user (chat only). All rows bad = refused'],
          ['update_prices_by_code', 'setup manage', 'POST /inventory/price-update (dry_run on the card)', 'supplier + rows { code, price } (up to 200, said or read from a PDF, photo or email) or attached_file (a CSV or text file attached in this chat, sent as the file); the card lists each change (code, item, old to new price, % with 20% or more marked) and the codes not found, switched off, on two products and rows left out (priceUpdateCard()); no change = refused. Pins the supplier id'],
          ['check_catalogue', 'setup view', 'GET /inventory/check', 'Codes on two products, items in use with one name, items nobody sells, prices without a code per supplier; long lists capped with showing / of'],
          ['switch_items', 'setup manage', 'POST /inventory/items/bulk (dry_run in describe)', 'items (names, codes or ids, up to 50) + on; the card says what changes, items on open orders (switching off) and codes another item uses (switching on: refused). Pins the item ids'],
          ['set_out_of_stock', 'use on Supplier orders, or manage on Order approval or its setup (requireMarkStock())', 'PUT /purchasing/quotes/:id/stock', 'item (a name, or a supplier\'s code typed in whole: that price), supplier, pack or quote_id (stockPlan()); until (the first day it can be delivered again: after today at the first venue, else refused before a card) or back_in_stock (refused when it isn\'t marked), + note; the card warns when it replaces a date already set. Pins the quote id'],
          ['update_order', 'purchasing use or approve manage (requireDraftOrApprove(); needs use)', 'PUT /orders/:id/lines', 'planOrder(): the venue\'s draft, or order_id (orderVenue(), openOrder()); lines (on the order by our code, a supplier\'s code (which switches the line to that quote) or name, else GET /venues/:id/catalog, whose matched_quote_id names the quote), supplier/pack switch (a quantity left out converts with convertQty() and the card shows the amount before and after), fill_to_par (packsToPar), clear_all; only changed lines are sent, each with the quote_id the card shows (the API pins it). Lines whose price, supplier or item was switched off are listed under Can\'t be ordered yet. assertCanEdit(): a request waiting for approval only for an approver'],
          ['import_supplier_basket', 'as update_order (requireDraftOrApprove())', 'POST /orders/:id/reconcile (dry_run in describe)', 'The venue\'s draft or order_id (basketTarget(), assertCanEdit()); supplier (switched on); rows { code or name, pack, quantity } (up to 300, said or read from a PDF, photo or email) or attached_file (a CSV or text file attached in this chat, sent as text); keep_missing sends remove_missing: false. The card is the dry run: every line added, changed (and from which supplier or pack) and taken off (basketLines()), rounded quantities and codes not found, switched off, on two products or unreadable (basketWarnings()); nothing to change = refused. Pins the order and supplier ids'],
          ['request_order', 'purchasing use (requireDraft(); needs use)', 'PUT /orders/:id/lines, POST /orders/:id/request', 'Card per supplier: the day wanted (deliveries[].date, else "next delivery day when placed": only given days are stored), lines, note for the manager; lines out of stock for that day are warnings (stockWarnings())'],
          ['order_requests', 'any view', 'GET /orders?status=requested|draft, /orders/:id', 'Waiting orders (up to 15 in full: lines with asked_for), sent-back drafts with the reason, you_can_approve. Also a day_briefing part (orders_to_approve)'],
          ['send_back_order', 'approve manage', 'POST /orders/:id/return', 'order_id + reason'],
          ['split_order', 'approve manage', 'POST /pos/:id/split | /orders/:id/split', 'po or order_id; lines (item, packs) to move; delivery_date (deliveries[] per supplier for a request); splitPlan() refuses the same day, more than a line holds, the whole order and a split splitProblem() refuses; dayCheck() refuses a past day, and a day the supplier can\'t make unless agreed_with_supplier (top level, or per supplier in deliveries); the card warns when the supplier already has the PO'],
          ['place_order', 'approve manage (requirePlace(): else "use request_order")', 'PUT /orders/:id/lines, POST /orders/:id/submit', 'The draft, or order_id for a request. Card per supplier: delivery date (deliveries[].date, else the day the request asked for, "(as asked)", else next delivery), how it is sent, lines at fitQty(); warns on rounding, minimum order, a missed cutoff, no email address; dayCheck() (deliveryDayProblem()) refuses a past day, and a day off the delivery days or past its order deadline unless deliveries[].agreed_with_supplier (then a card warning and agreed: true on submit); lines whose price was switched off refuse (lineWarnings()); lines a supplier said are out of stock for the day are warnings, never a refusal (stockWarnings()). A supplier\'s note is deliveries[].notes, else the one asked for (also when cleared), else the venue\'s driver instructions, and is always sent. After the day check, a supplier with an open purchase order for that day (open_pos) needs deliveries[].existing_order: without it placeChecks() refuses (409) naming the order so the model asks; add_to_it sends existing: add (refused for one already sent), separate sends existing: separate; the card says added to PO-00012 or a separate order beside it, and the result marks added_to_it. Only overrides and notes are sent, so the route still picks the date at run time. The card pins planned_delivery { supplierId: date } for suppliers without a date given; run() refuses (409) when a supplier\'s first delivery day has moved since (a cutoff passed), so the order is never placed for a day the card didn\'t show; and order_id with planned_lines (each line\'s item, quantity and price), refused the same way when the draft was changed since and sent as the submit\'s lines'],
          ['send_purchase_order', 'purchasing or approve manage', 'POST /pos/:id/send | /mark-sent, PATCH /pos/:id', 'email needs an address (resend allowed, warned) and goes now (sent_on / sent_time refused); other ways (printed, pdf, excel, phone, website, other) need To send. supplier_ref is required for a supplier with ref_required when marking sent (sendCheck()), and after an email it is saved with a PATCH; sent_on / sent_time (venue time, sentWhen() with zonedInstant()) give when it went, refused when still to come or over 14 days ago (the API checks again: not before the order was made)'],
          ['change_purchase_order', 'purchasing or approve manage; lines and add: approve', 'PATCH /pos/:id, PUT /pos/:id/lines', 'supplier_ref sets, corrects or (null) clears the supplier\'s reference at any status but cancelled (a reference alone also on a received order, with no tell-the-supplier warning); lines and add only while To send; lines named by their supplier code or item name (pickPoLine()); add only from the PO\'s supplier (GET /venues/:id/catalog?supplier_id=; a code typed in whole adds that quote); a product already on the order tops its line up, and the card says so; changed quantities show fitQty() (the API rounds them the same way); a new delivery_date goes through dayCheck() (agreed_with_supplier); an empty order is refused'],
          ['cancel_purchase_order', 'approve manage', 'POST /pos/:id/cancel', 'Warns to tell the supplier when already sent'],
          ['book_in_without_order', 'purchasing or approve manage', 'POST /venues/:id/deliveries', 'A delivery with no order, where the settings let the person (each supplier\'s no_order from GET /venues/:id/suppliers?all=1): items by name or code on the supplier\'s packs, else came_as; a price only from someone who sees them; warns when the supplier has orders still to come.'],
          ['receive_delivery', 'purchasing or approve manage', 'POST /pos/:id/receive', 'Lines not named arrived as ordered (or keep what an earlier booking-in recorded); a correction keeps the checks, temperatures (tempsOf()), accepted, corrective action and notes not said again; chilled/frozen temperature asked for when such goods arrived; writes fs_delivery_checks'],
          ['start_return', 'purchasing use, or approve manage (needs: use; inventory phase 9b)', 'GET /pos/:id/returns, POST /pos/:id/returns', 'Consequential. The delivery by po (findPo()) or supplier (their latest received at the venue, GET /pos?status=received&limit=1); lines by supplier code or item name among the lines with something left (pickPoLine()), packs default to all left; no lines: the lines the route prefills (damaged as damaged, substituted as wrong_item), else 422; returnLinesProblem() before the card; with_delivery sends returned_at = the delivery\'s received_at. The card shows the credit expected only with prices (show_prices); the result has the return\'s label and page /purchasing?tab=returns, no ids'],
          ['supplier_returns (tools/purchasingReturns.js)', 'any purchasing module, view', 'GET /returns', 'Reads returns (kind return only; credit requests for invoices are counted, not listed), by status, owed or overdue; money only with show_prices'],
          ['send_return', 'approve manage', 'POST /returns/:id/send | mark-sent', 'By number, or a supplier\'s only one waiting. how email sends, the other RETURN_SENT_VIA ways only mark it'],
          ['record_credit_note', 'approve manage; the amount needs supplier prices', 'POST /returns/:id/credit', 'A credited return is changed only by its number; the date and amount not said are kept'],
          ['fill_suggested_order', 'purchasing use or approve manage, and stock view', 'POST /orders/:id/suggest (dry_run for the card, then its stamp), PUT /orders/:id/lines with shown', 'The order form\'s Suggest on a draft: kept in supply_order_suggestions on Confirm only, then its quantities put on the lines at the prices suggested'],
        ]}
      />
      <P>
        Quantities on orders are packs of the chosen quote, as on the Supplier orders page. Both
        chat (each tool&apos;s <Mono>activity</Mono>) and Activity (<Mono>ACTION_LABELS</Mono> in{' '}
        <Mono>shared/pepperActions.js</Mono>, <Mono>changeDetail()</Mono> in{' '}
        <Mono>AiAssistant.jsx</Mono>) label the new tools. The
        staff prompt (<Mono>prompts.js</Mono>) says to prefer <Mono>receive_delivery</Mono>{' '}
        over <Mono>log_delivery</Mono> when a delivery has a purchase order.
      </P>
      <H3>Staff: menu tools</H3>
      <P>
        <Mono>tools/menus.js</Mono>. Reads need <Mono>menus</Mono> view; changes and publishing
        need <Mono>menus</Mono> manage (<Mono>requireEdit()</Mono>, the menu write routes&apos;
        own rule since the View / Manage rollout). Change tools write the draft and say so
        (<Mono>SAVED</Mono> / <Mono>REMOVED</Mono> messages); <Mono>publish_menu</Mono> makes
        it live (migration 165, see Menus &rarr; Publishing). Every menu read goes through <Mono>GET /api/menus</Mono> /{' '}
        <Mono>GET /api/menus/:id</Mono> (<Mono>loadMenuFull()</Mono>), tags through{' '}
        <Mono>GET /menus/dietary/all</Mono>, option groups through{' '}
        <Mono>GET /menus/variant-groups</Mono>; <Mono>list_menus</Mono> counts dishes with SQL
        filtered by <Mono>tenant_id</Mono>.
      </P>
      <P>
        Every change is the menu&apos;s own whole-tree save (<Mono>PATCH /api/menus/:id</Mono>,{' '}
        <Mono>upsertMenuTree()</Mono>). The body comes from <Mono>menuSaveBody(full)</Mono>,
        exported from <Mono>routes/menus.js</Mono>: it turns <Mono>loadMenuFull()</Mono> output
        back into the PATCH body with every menu, section, dish and footer-note field and their
        ids, so an untouched save changes nothing (tested by a round trip) and print designs,
        combos and till fields keep pointing at the same rows. <Mono>/duplicate</Mono> uses
        it too (with fresh ids). A tool edits that body and <Mono>saveBody()</Mono> renumbers{' '}
        <Mono>sort_order</Mono> by position and PATCHes. <Mono>describe()</Mono> and{' '}
        <Mono>run()</Mono> share one plan function each (<Mono>planCreate</Mono>,{' '}
        <Mono>planAdd</Mono>, <Mono>planUpdateDish</Mono>, <Mono>planPrices</Mono>, ...); the run
        reloads the menu and re-applies the plan, so an edit made on the Menus page between the
        card and Confirm is kept.
      </P>
      <DataTable
        head={['Tool', 'Route(s)', 'Notes']}
        rows={[
          ['list_menus', 'GET /menus?status=1 + SQL counts', 'Venue, shown_to_guests, publish (live / draft changes not published / never published, scheduled publish), sections, dishes'],
          ['get_menu', 'GET /menus/:id[?version=live], /menus/variant-groups', 'The draft unless version live (404 text when never published); dishes with price or option prices (the dish\'s own, from loadMenuFull options[]), allergens with level, dietary, calories, online off, a combo\'s steps; descriptions with details or one section; lists tags and option groups; publish status'],
          ['find_dishes', 'GET /menus, /menus/:id?version=live, /menus/dietary/all', 'search words (name, native name, description, and option group and choice names: matching_option names the choice, e.g. Protein: Tofu), has (all tags), free_from (allergens; removable listed as ask_for_it_without, may_contain blocks; a dish with nothing recorded, or a code that names no tag, goes in no_allergens_recorded by allergensKnown()); not_marked (dietary tags it must not carry); a combo is answered apart (combos) by every dish it can hold, from GET /menus/:id/allergens?version=live with dishFit() (shared/allergyWords.js, the Allergy check page\'s rule), a draft\'s named in combos_left_out; options_not_checked on a dish or combo with choices; menus_not_looked_at past 20; live versions shown to guests unless include_unpublished (adds hidden menus, and drafts of menus never published, marked not_published) or version draft; 60 shown'],
          ['create_menu', 'POST /menus, PATCH /menus/:id (DELETE on failure)', 'Sections and up to 50 dishes in one call (BATCH_DISHES); unpublished unless published: true. A bigger menu: the rest with add_dishes, see Batches below'],
          ['update_menu', 'PATCH /menus/:id', 'Name, venue / all venues, published, tagline, service times, intro'],
          ['duplicate_menu', 'POST /menus/:id/duplicate (+ PATCH to rename)', 'Copy is unpublished; designs remapped by the route'],
          ['add_dishes', 'PATCH /menus/:id', 'Existing or new sections, up to 50 dishes per call; same-name dish in that section skipped unless update_existing. May name a menu this chat\'s create_menu card is still waiting to make (loadForAdd())'],
          ['update_dish', 'PATCH /menus/:id', 'Fields, allergens / add / remove (with level), dietary the same, options / remove_options, move_to_section, position, after_dish. Name the section when the dish is in several (409 otherwise). Warns on allergen changes and on a price change over 50%'],
          ['remove_dishes', 'PATCH /menus/:id', 'Destructive; warns when a combo offers a removed dish (it loses that choice)'],
          ['update_section', 'PATCH /menus/:id', 'Title, subtitle, visibility, VAT takeaway / eat in, position or after_section'],
          ['remove_section', 'PATCH /menus/:id', 'Destructive; its dishes go too'],
          ['change_prices', 'PATCH /menus/:id', 'Whole menu, sections or dishes; percent / amount / set; round_to 1/5/10/50/100p up, nearest or down; include_options (default on) writes per-dish option overrides'],
          ['publish_menu', 'GET /menus/:id/publish, POST /menus/:id/publish', 'Now, or date + time (venue local via zonedInstant(), menuTz() = the menu\'s venue else the first); card lists diffMenus() changes, warns on price changes, a later scheduled publish and shown_to_guests off; 422 nothing to publish, past time or over 400 days'],
          ['cancel_menu_publish', 'GET /menus/:id/publish, DELETE /menus/:id/releases/:id', 'The one scheduled publish, or the one on date when there are several (409 lists them)'],
        ]}
      />
      <P>
        Options: dishes only use the tenant&apos;s option groups (<Mono>menu_item_variant_groups</Mono>{' '}
        with per-dish <Mono>overrides</Mono>); the tools never write ad-hoc{' '}
        <Mono>variants</Mono> and never change a group or its options. A choice the group
        doesn&apos;t have is refused with the group&apos;s choices; an unknown group name makes a new
        group (<Mono>POST /menus/variant-groups</Mono>, prices from the first dish that gives
        them) at run time, named in the card&apos;s warnings. Allergens and dietary tags are
        matched to the tenant&apos;s tags by label, code or common names (soy, shellfish, dairy,
        wheat ...); an unknown tag is left off and listed on the card, never created. Prices
        in and out are pounds. Not covered: dish photos, combo steps, print designs and
        print options, till fields, deleting a menu, the tag list.
      </P>
      <P>
        <strong>Batches.</strong> A tool call is written by the model in one reply, and a reply
        stops at <Mono>MAX_TOKENS</Mono> (16,000) in <Mono>chat.js</Mono>; a whole menu read from
        a photo (hundreds of dishes with options and allergens) was cut off and came back as
        "Not done". So <Mono>create_menu</Mono> and <Mono>add_dishes</Mono> take at most{' '}
        <Mono>BATCH_DISHES</Mono> (50) dishes per call, and <Mono>import_price_list</Mono> 100
        rows. The prompt has the model make the menu with its first sections, then call{' '}
        <Mono>add_dishes</Mono> for the rest straight away, a section or two at a time, without
        waiting for the first card. <Mono>loadForAdd()</Mono> makes that work before the menu
        exists: when the named menu isn&apos;t there, it looks for this chat&apos;s latest{' '}
        <Mono>create_menu</Mono> card for that exact name (<Mono>createCardFor()</Mono>). A card
        still waiting: the add card is planned against the menu as that card would make it
        (<Mono>planCreate()</Mono> of its stored input), titled "(new menu)" with a "Confirm ...
        first" line, and its run refuses (409) until the create card has been confirmed. A
        create card cancelled or expired: refused, with "make it again". The exact name match
        stops dishes landing in another menu whose name merely starts the same. A tool call cut
        off anyway gets a result (<Mono>CUT_OFF</Mono>) telling the model to split it.
      </P>
      <H3>The dish search and the guests&apos; find_dishes</H3>
      <P>
        One dish search, <Mono>api/src/ai/tools/dishSearch.js</Mono> (a helper: it exports no{' '}
        <Mono>tools</Mono>), serves the staff <Mono>find_dishes</Mono> and the guests&apos;{' '}
        <Mono>find_dishes</Mono> (16 Dec 2026). <Mono>matchDish(item, section, menu, {'{ words, has, free, foodOnly }'})</Mono>:
        every search word in the dish&apos;s name, native name or description, or in an option
        group or choice name (the choices found go back as <Mono>options</Mono>); every{' '}
        <Mono>has</Mono> tag; no <Mono>free</Mono> allergen (<Mono>removable</Mono> stays and is
        returned in <Mono>ask</Mono>, <Mono>may_contain</Mono> counts as having it); retail goods and
        services never answer a tag question (<Mono>needsAllergens(itemType())</Mono>). Also there:{' '}
        <Mono>findTag()</Mono>, <Mono>dishTags()</Mono>, <Mono>dishOptions()</Mono>,{' '}
        <Mono>readWants()</Mono> (a guest&apos;s words as tags: veggie, plant based, gf, &quot;no
        nuts&quot;, &quot;dairy free&quot;, &quot;peanut allergy&quot;; a vegetarian wish is met by
        a tag that says vegan outright; a word is a dietary tag only by <Mono>findTag()</Mono> on the
        word or its guest synonym, never a tag whose label only starts with it (&quot;Vegan on
        request&quot;); an allergen-free wish (&quot;gluten free&quot;, coeliac, &quot;dairy
        free&quot;, or a tag labelled &quot;Nut free&quot;) also puts its allergen in{' '}
        <Mono>free</Mono>, so contains and may contain block the dish and no allergen tags list it
        apart; words naming no tag come back in <Mono>unknown</Mono>),{' '}
        <Mono>spicyTags()</Mono> (dietary tags whose code or label says spicy, hot or chilli, or with a
        chilli glyph) and <Mono>spiceChoice()</Mono> (an option group named spice, heat or chilli, or
        with two choices such as Mild and Hot).
      </P>
      <P>
        The guests&apos; <Mono>find_dishes</Mono> (both guest channels, read only; input{' '}
        <Mono>venue_id</Mono>, <Mono>search</Mono>, <Mono>dietary</Mono>, <Mono>avoid</Mono>,{' '}
        <Mono>mild</Mono>, <Mono>menu</Mono>) checks the venue with <Mono>guestVenue()</Mono> like the
        other guest tools (the website chat: its own group only) and reads{' '}
        <Mono>guestMenus()</Mono>: <Mono>loadMenuVersions(tx, tenant, {'{ venueId, publishedOnly: true }'})</Mono>{' '}
        (the live release of the menus shown to guests at the venue; never the draft tables),
        sections with visibility <Mono>show</Mono> only, tags through <Mono>menuTags()</Mono>{' '}
        (show_on_menu), <Mono>soldOutItemIds()</Mono> at the venue and each menu&apos;s times
        (<Mono>loadMenuTimes()</Mono>, else <Mono>service_times</Mono>). With no filter it lists the
        menus, sections and dish names (150 at most). A dish: name, menu, section, price (or{' '}
        <Mono>choices</Mono> with prices), description (200 characters), dietary labels, allergens by
        level (<Mono>contains</Mono>, <Mono>may_contain</Mono>, <Mono>can_be_made_without</Mono>),{' '}
        <Mono>matching_option</Mono>, <Mono>ask_for_it_without</Mono>, <Mono>spice_choice</Mono>,{' '}
        <Mono>sold_out</Mono>, <Mono>menu_times</Mono>; 25 at most. Words naming no tag, or mild on a
        menu with no spicy tag, return <Mono>not_understood</Mono> with the menu&apos;s tags and search
        nothing. A dish with no allergen tags says &quot;no allergen information online: ask the
        restaurant&quot; and never passes <Mono>avoid</Mono> (it is listed in{' '}
        <Mono>no_allergen_information</Mono>); a venue whose menus carry no allergen tags at all
        answers an <Mono>avoid</Mono> with that and no dishes. Every answer, the{' '}
        <Mono>not_understood</Mono> ones and &quot;the menu isn&apos;t online&quot; included, carries{' '}
        <Mono>ALLERGY_NOTE</Mono> (tell the staff about any allergy when booking and ordering). Meal
        deals (<Mono>kind combo</Mono>) answer no tag question. The menus area records no
        per-dish &quot;allergens checked&quot; mark for guests (the recipes area&apos;s allergen
        check is a staff check), so none is used. Tests: <Mono>api/test/pepper-guest-menu.test.mjs</Mono>.
      </P>
      <P>
        Links: <Mono>siteUrl()</Mono> in <Mono>tools/guest.js</Mono> gives the site&apos;s home page
        (origin with a trailing slash) when the group has one active venue (<Mono>SITE_VENUES</Mono>,
        the count the site makes: <Mono>soleVenueOf()</Mono> in <Mono>siteDataSvc.js</Mono> sends{' '}
        <Mono>/locations/{'{slug}'}</Mono> home on such a site), else{' '}
        <Mono>/locations/{'{slug}'}</Mono>. The guest prompt (<Mono>guestInstructions()</Mono>) has
        the model answer menu, dietary and allergy questions with <Mono>find_dishes</Mono>, recommend
        only what it returned with the reason from the data, ask one short question when vague and
        add the allergy line; the website chat&apos;s step 4 says the guest confirms in a window over the
        page (the website area&apos;s <Mono>ai_chat.eta</Mono>, whose buttons are Confirm, No, thanks and
        Back to chat). A bare &quot;nut&quot; (&quot;nut allergy&quot;, &quot;no nuts&quot;, a Nut free
        tag) avoids peanuts too in <Mono>readWants()</Mono>; &quot;tree nuts&quot; stays tree nuts.
      </P>
      <H3>Staff: the rest of Pepper (rota, cash, orders, till, customers, venue, website)</H3>
      <P>
        Same rules as the other staff tools: <Mono>requireStaffPermission(ctx, module, level)</Mono>{' '}
        with the page&apos;s own module, every read and change through the admin route with{' '}
        <Mono>callApi()</Mono> (so the route&apos;s gates, figures and redaction apply), confirm
        tools for every change with <Mono>describe()</Mono> and <Mono>run()</Mono> sharing one
        plan function (re-planned at run time, so a change made on the page between the card
        and Confirm is seen), and an <Mono>ai_actions</Mono> row per change through{' '}
        <Mono>audited()</Mono>. Venues are named (<Mono>venueFor()</Mono>); dates default to
        today at the venue. Figures (pay, tips, variance, till totals) are always the
        route&apos;s own: the tools never add them up.
      </P>
      <DataTable
        head={['Tool', 'Permission', 'Route(s)', 'Notes']}
        rows={[
          ['list_staff / whos_working / rota_week', 'staff view / rota view', 'GET /api/rota/venues/:v/staff, /weeks/:monday', 'Working, sick or off, away (off_days), closed days; rota_week also lists removed and away staff'],
          ['set_rota', 'rota manage', 'GET then PUT /api/rota/venues/:v/weeks/:monday/entries', 'rotaPlan(): one week, many changes; people from staff + removed_staff + away_staff; refused on off days with the reason; day_parts takes a shift (the only active one when there is one), hourly takes periods (a shift name gives its times; an overlapping period replaces the old one); status off without shift/times clears the day; an absence status without them marks the day\'s entries. Sends the whole week (the PUT replaces it) and removed_staff_ids only when someone is put back on'],
          ['copy_rota_week', 'rota manage', 'POST .../weeks/:to/copy { from_week }', 'Default last week onto this week; card counts entries replaced'],
          ['rota_pay / rota_tips', 'rota_pay view / rota_tips view', 'GET .../weeks/:monday/pay', 'The redacted pay payload (redactWeek()); a refusal says if the other half is visible'],
          ['add_pay_adjustment / fill_wages_from_rota', 'rota_pay manage', 'POST .../pay-adjustments, .../fill-wages', 'Card warns when the week\'s wages were already filled (SQL with a tenant filter)'],
          ['adjust_tips / set_tip_pot_amounts', 'rota_tips manage', 'POST .../tip-moves, PUT .../pot-lines', 'move / add / remove in points or £; a total split equally to 2dp (remainder to the first person) or per person; pot lines named "Line" or "Pot: Line"'],
          ['add_staff_member / update_staff_member / set_staff_leaving / add_time_off / remove_time_off', 'staff manage', 'POST, PATCH .../staff[/:id], PUT .../leaving, POST / DELETE .../off-periods', 'Leaving and off periods dry-run first so the card counts the rota entries that come off. update_staff_member\'s role and pay change from_week (default this week; a later week is the API\'s 422) and dry-run first: the card says what earlier weeks keep (changes[].kept), the weeks on the rota and filled wages it reaches, and each later change it replaces; a role or pay the person already has in every week from that week is said so and not saved (422 when nothing moves), and run() reports only what the save wrote (Staff & Rota, Rules by week)'],
          ['cash_day / cash_week / wages_week', 'cash_recon view', 'GET /api/venues/:v/cash-recon/config, /daily/:date, /week/:monday, /week-detail/:monday, /wages/:monday', 'Variance from the /week route only (the same figure as the page); fields not entered listed'],
          ['record_cash_day', 'cash_recon manage', 'GET then PUT .../daily/:date', 'recordPlan() rebuilds the whole-day body: existing entries kept, every expense with vat_amount and paid_by_card, notes only when given (the PUT keeps the note when the key is absent); income split with splitIncome() from services/reconFill.js, the same split Loyverse / GloriaFood fills use'],
          ['add_expense / submit_cash_day', 'cash_recon manage', 'POST .../expenses, POST .../daily/:date/submit', 'A submitted day refuses a new expense (card and route); the submit card shows the totals and variance'],
          ['mark_wages_paid', 'cash_recon manage', 'GET then PUT .../wages/:monday', 'wagesPlan() rebuilds the whole-week body, changing only cash_amount and paid_date; header notes kept'],
          ['fill_cash_from_till', 'cash_recon manage', 'POST /api/loyverse|gloriafood/venues/:v/preview, /apply', 'Up to 14 days; submitted days skipped; card per day plus payments not mapped'],
          ['online_orders / online_orders_report', 'web_orders view', 'GET /api/orders?venue_id&date, /api/orders/report', 'findOrder(): the day\'s number ("12", "#12", "GF 3"), the guest\'s name, or an id'],
          ['update_online_order', 'web_orders manage', 'POST /api/orders/:id/status | /promised | /mark-paid, /api/orders/gloriafood/:id/status', 'accept (prep_minutes), preparing, ready, collected or sent_out (both are completed; the words go by what the order is), reject / cancel (reason; a paid order is refunded by the route), retime, paid_cash, paid_card'],
          ['online_order', 'web_orders view', 'GET /api/orders (the day, to find it), /api/orders/:id', 'The order\'s window in words (shared/orderWords.js); a GloriaFood order gives its board row'],
          ['refund_online_order / pause_online_orders', 'web_orders manage', 'POST /api/orders/:id/refund, /api/orders/pause/:v', ''],
          ['ordering_setup (tools/orderingSetup.js)', 'web_ordering_setup view', 'GET /api/orders/settings/:venueId', 'Words from shared/orderingSetupWords.js, the page\'s own; dayWindows() for a date, checkPostcode() for a postcode'],
          ['change_ordering_hours', 'web_orders manage', 'POST /api/orders/hours/:venueId', 'Reversible: Undo only while today\'s hours are as it left them'],
          ['change_ordering_setup', 'web_ordering_setup manage', 'PUT /api/orders/settings/:venueId', 'Reversible. The whole settings go back with its own keys changed; the card pins a stamp of those keys, and Undo compares them. whatStops() before and after: what would now stop every order is a warning, and in the answer'],
          ['change_delivery', 'web_ordering_setup manage', 'PUT /api/orders/settings/:venueId', 'Reversible, by the same plan, stamp and Undo (setupPlan(), saveSetup(), undoSetup()). changeAreas() finds an area by a postcode in it or its name; readPostcodes() and areasProblem() in shared/delivery.js are the page\'s rules'],
          ['sold_out / set_sold_out', 'web_orders view / manage', 'loadMenuVersions(..., publishedOnly) + soldOutRows(); PUT /api/orders/availability/:v/:itemId', 'Dishes by name on the live menus; every item id with that name is marked (today | indefinite | back on)'],
          ['till_day / till_checks / kitchen_report', 'pos_reports view', 'GET /api/pos/venues/:v/days, /days/:id, /checks, /kitchen-report', 'Default the latest trading day; live X while open, else the Z'],
          ['find_customers / customer_details', 'customers view', 'GET /api/customers?q=, /api/customers/:id', 'find_customers adds each customer\'s next booking (one SQL query, tenant filter)'],
          ['update_customer / unsubscribe_customer / anonymise_customer', 'customers manage', 'PATCH /api/customers/:id, POST .../unsubscribe, .../anonymise', 'anonymise is destructive (MCP destructiveHint); the card says it can\'t be undone'],
          ['opening_times / close_dates / remove_closure', 'schedule view / manage', 'GET /api/venues/:v/schedule, /schedule/exceptions, /schedule/overrides; POST / DELETE /schedule/exceptions', 'A closure is an exception with is_closed and priority 10; the card counts bookings already in the dates (they stay), and card and answer name the days online ordering is open (onlineDays(): loadSettings(), dayWindows()), which a closure doesn\'t close'],
          ['list_tables', 'tables view', 'GET /api/venues/:v/tables, /combinations', ''],
          ['booking_rules / update_booking_rules', 'rules view / manage', 'GET, POST, PATCH /api/venues/:v/rules', 'PATCH when the venue has rules, else POST the defaults merged with the change (then PATCH the table-joining flags the POST doesn\'t take); hold_minutes → hold_ttl_secs'],
          ['brand_look / change_brand / change_look / set_own_look', 'website view / manage', 'GET and PATCH /api/website/brand-defaults, /api/website/config?venue_id=', 'The brand, a theme and the layout (tools/brand.js, area brand): Docs, Website CMS, Pepper and the brand. A card\'s line that names a brand colour ("Main colour: #630812") draws a chip beside it: lineColour() in shared/brandLook.js, ActionCard.jsx'],
          ['practice_layout / use_practice_layout', 'pos_setup view / manage', 'GET, POST /api/practice-location/:practiceId/layout', 'What is different in a venue\'s practice layout, and that layout used at the live venue (tools/scene.js, area scene). The card lists what changes and is held to the two versions it showed; Undo is .../layout/undo.'],
          ['website_status / publish_website / set_website_banner', 'website view / manage', 'GET /api/website/tenant-site[/publish-status, /publishes], POST .../publish, PATCH /api/website/tenant-site', 'website_status gives who last published and the last three publishes from History (when, how, who, what changed; Pepper\'s read Pepper, for <name>). publish_website sends AS_PEPPER (api/src/middleware/via.js), so History records it as Pepper\'s, for the person, and an identical publish answers Nothing new. Rolling back is in the admin only (Website, Publish, History). The banner needs no publish: it is read live from tenant_site (siteBanner() in shared/siteConfig.js), never from the published copy (migration 339 took it out), and website_status never lists it as waiting; turning it on with no text reuses the last text; the severity is BANNER_SEVERITIES and the undo keeps SITE_BANNER_FIELDS'],
          ['list_promotions / switch_promotion', 'promotions view / manage', 'GET /api/promotions, PATCH /api/promotions/:id/active', 'Described with promoSummary() / promoTerms() / promoRunning() from shared/promotions.js'],
          ['list_reviews / moderate_review', 'website view / manage', 'GET /api/reviews, /reviews/stats, PATCH /api/reviews/:id', 'A review by id, reviewer name or words from it'],
          ['screens_status / reload_screen', 'screens view / manage', 'GET /api/screens/screens, GET /api/screens/messages, POST .../:id/reload', 'Words from shared/signageWords.js, the signage pages\' own'],
          ['show_screen_message / take_message_off (tools/screens.js)', 'screens use', 'POST /api/screens/messages, DELETE .../messages/:id', 'show is reversible with Undo; take off pins the ids its card listed'],
          ['change_screen_shows (tools/screens.js)', 'screens use', 'POST /api/screens/screens/show', 'Undo puts each screen\'s own back, refused when one has changed since or what it showed was deleted. Screens in a wall are left out'],
          ['set_login (tools/logins.js)', 'listed with modules team; the owner only (ownerFirst())', 'PATCH /api/team/:userId { is_active }', 'Destructive both ways (typed word: their surname); words from shared/loginAsks.js; chatOnly, and refused on the staff connector, which shows no card'],
          ['email_log', 'email_templates view', 'GET /api/email-templates/log?limit=200', 'search by guest name or email; only_failed'],
          ['report_issue / list_issues / request_feature', 'issue_log manage / view, feature_requests manage', 'POST, GET /api/issues, POST /api/feature-requests', 'list_issues keeps only this tenant\'s rows (the route lists every tenant only for a platform admin asking with ?scope=all)'],
          ['open_page', 'the page\'s own module, view', 'DEFAULT_NAV_TREE pruned to the pages the person can view (pagesTree(), page-list names from ROUTE_CATALOG), searched with the menu search\'s searchNavTree() (shared/navSearch.js); pageLink() (shared/nav/links.js)', 'Since 22 Nov 2026 one matcher: the menu search\'s ranking, then pickPages(): a page whose whole name or address was asked for; else the pages whose search words hold the phrase word for word when it has a filler word ("cash up", "page designer"); else the best with any page within one place (label 4 - keywords 3) of it as choices (at most 6). Its own synonyms (ALSO) are now the pages\' keywords. Optional venue (by name, venueFor()), date, week (any day; its Monday), tab: the link carries only what the page accepts (opens_at says where; note says what it left out). staff_chat gets [Label](/route?venue=..) that ChatView renders as an in-app Link (only a path of the office itself: appPath(), sameOriginPath() in shared/links.js since 18 Dec 2026, as a leading slash alone let /\\host through to another site; anything else shows as words, and the nav card drops it), MCP gets the full address on officeOrigin(); several matches return choices, each link built for its own page. Since 23 Nov 2026 the person\'s own menu too: navTreeFor(staffReq(ctx)) through pagesTree(..., { own: true }) is searched beside the standard tree and bestByRoute() keeps each page once (the own menu winning a tie); page is the name in their menu, standard_name the page-list name when it differs, and a page they can view that their menu leaves out (hidden from their role, never added) is still offered with in_menu: false. A group with no nav_items has the standard menu'],
          ['how_do_i', 'none (anyone with Pepper; OPEN_TOOLS)', 'searchHelp() in ai/helpIndex.js', 'Up to three Help passages, each with [Help: heading](/help#anchor) in the chat or the full address over MCP; nothing found = answers [] and a note to say so'],
          ['what_can_i_do', 'none (open area); each change judged by its tool\'s own modules and level', 'findObjects() in shared/registry/index.js, objectActions() in ai/registry.js, staffPermissionLevels()', 'you_can (card by class, before_it_runs from preconditions, undo) / you_cant (why_not: the permission) / forms / page; a change asked about that no tool makes gets a note'],
          ['day_briefing', 'each part its own (the reading tools it calls)', 'day_overview, whos_working, hs_status, purchase_orders (due today, and late: true as orders_running_late), order_requests, cash_day, online_orders, sold_out, email_log, screens_status (tools/briefing.js PARTS)', 'One venue, default today; a part refused with 403 goes in not_included, any other failure is an error line for that part only'],
        ]}
      />
      <H3>Help answers, the day briefing and the page note</H3>
      <P>
        <Mono>how_do_i</Mono> (<Mono>tools/general.js</Mono>) searches the Help page itself:{' '}
        <Mono>ai/helpIndex.js</Mono> reads every section file in{' '}
        <Mono>admin/src/pages/help/</Mono> from the checkout (or <Mono>HELP_SOURCE_DIR</Mono>),
        all but <Mono>parts.jsx</Mono>, in the page&apos;s order (the number in each file&apos;s{' '}
        <Mono>export const order</Mono>, then its id, read from the source as text), cuts them at each{' '}
        <Mono>{'<section id data-help>'}</Mono>, H2 and H3, turns the JSX into plain text
        (DataTable rows become lines) and ranks passages with BM25, headings counting three
        times. The index is built on first use and again when a file is added, removed or
        changed (its mtime), so a deploy refreshes it; no database, no embeddings. The Pepper section scores lower
        unless the question is about Pepper. Links go to the subsection:{' '}
        <Mono>helpSlug()</Mono> (<Mono>shared/help.js</Mono>) makes the same anchor on both
        sides, the page&apos;s <Mono>H3</Mono> (<Mono>help/parts.jsx</Mono>) giving itself that id (only when its heading is
        plain text) and <Mono>Help.jsx</Mono> scrolling to the hash after it renders. A heading
        used twice links to its section instead.
      </P>
      <P>
        <Mono>day_briefing</Mono> (<Mono>tools/briefing.js</Mono>) runs the reading tools in{' '}
        <Mono>PARTS</Mono> side by side as the person asking, so each keeps its own permission
        check, and trims what they return (big parties are 8 or more, lists capped at 10-15).
        A new part is one line in <Mono>PARTS</Mono> calling an existing tool&apos;s{' '}
        <Mono>run()</Mono>; never query tables there. The tool has to be in the file&apos;s own{' '}
        <Mono>ALL</Mono>, and a part that fails for any reason but the person&apos;s role is written to the API&apos;s log
        (<Mono>day_briefing: a part failed</Mono>).
      </P>
      <P>
        The page note: pages that show one venue and day or week call{' '}
        <Mono>usePepperPage({'{ venueId, date | week }'})</Mono> (<Mono>lib/pepperPage.js</Mono>:
        Timeline, Bookings, Rota, Food safety, Online orders, Cash-up). The drawer&apos;s{' '}
        <Mono>ChatView pageAware</Mono> sends <Mono>page: {'{ path, venue_id, date, week }'}</Mono>{' '}
        with each message (not from /ai or /mobile) and shows it as a chip the person can turn
        off. The phone&apos;s Pepper page (<Mono>MobileAssistant.jsx</Mono>) sends{' '}
        <Mono>{'{ path, venue_id }'}</Mono> through <Mono>sendFrom</Mono>, the venue picked there or on Today
        (<Mono>maca_today_venue</Mono>), else the shared device&apos;s; the route adds a shared device&apos;s venue
        (<Mono>req.sharedDevice.venue_id</Mono>) for a page that names none, and the line then says where they are
        (&quot;Sent from the phone app, at venue ...&quot;). Links in an answer go through <Mono>linkFor</Mono> as the
        cards&apos; buttons do. <Mono>pageNote()</Mono> in <Mono>ai/chat.js</Mono> names the page from{' '}
        <Mono>ROUTE_CATALOG</Mono> (longest matching route) and the venue from the
        tenant&apos;s own venues. Another tenant&apos;s venue id in{' '}
        <Mono>page</Mono> (<Mono>venue_id</Mono>, or <Mono>report.venue_ids</Mono>) is refused by{' '}
        <Mono>refuseOtherTenantsVenues</Mono> like any body. Anything else in <Mono>page</Mono>{' '}
        that doesn&apos;t fit its schema is dropped (<Mono>.catch(undefined)</Mono> on{' '}
        <Mono>page</Mono> and on <Mono>page.report</Mono>), never a reason to refuse the message:
        the path rule once refused every message sent from a starter report&apos;s page, whose
        address holds a colon. The report pages add <Mono>report</Mono> (Reports, below); names
        a group typed (a report&apos;s, a venue&apos;s) go into the line through{' '}
        <Mono>oneLine()</Mono>: one line, no brackets or double quotes, 120 characters at most.
      </P>
      <P>
        The date line: every staff chat message, from any screen, starts with{' '}
        <Mono>nowNote()</Mono>: <Mono>{'[Now: <weekday day month year> (YYYY-MM-DD), HH:MM.]'}</Mono>{' '}
        at the tenant&apos;s active venues (one line per time zone, with the venue names when there
        are several). The model has no clock: without it, a tool that needs a date (then{' '}
        <Mono>day_overview</Mono>, whose date is now optional and defaults to today at the venue)
        got a guessed one, and the model blamed &quot;the app&apos;s clock&quot; (17 Oct 2026).{' '}
        <Mono>contextNote()</Mono> joins the date line and the page line into one text block with{' '}
        <Mono>_context: true</Mono> before the message (older messages carry{' '}
        <Mono>_page: true</Mono>): sent to the model (marker stripped by <Mono>clean()</Mono>),
        left out of the display items and the chat title. The staff chat&apos;s instructions say
        how to use both lines. The date never goes into the system prompt, which is stored once
        per chat and replayed with the cache. MCP clients get no line (their own app knows the
        date); their tools default to today where a date is optional.
      </P>
      <P>
        Every tool has a chat label (its <Mono>activity</Mono>, gathered into{' '}
        <Mono>ACTIVITY</Mono> in <Mono>chat.js</Mono>, for reads; the card title for changes),
        and every change tool an Activity label and detail (<Mono>ACTION_LABELS</Mono> in{' '}
        <Mono>shared/pepperActions.js</Mono>, imported as <Mono>TOOL_LABELS</Mono> in{' '}
        <Mono>AiAssistant.jsx</Mono>, and <Mono>changeDetail()</Mono> there). Still kept by hand
        beside the tools: <Mono>ACTION_LABELS</Mono> and <Mono>changeDetail()</Mono>,{' '}
        <Mono>VOICE_CONFIRM_TOOLS</Mono> and <Mono>HEAVY_TOOLS</Mono> in <Mono>chat.js</Mono>,
        and the forms (since 23 Nov 2026 one list, <Mono>shared/forms.js</Mono>, which{' '}
        <Mono>open_form</Mono> and <Mono>FormSheet.jsx</Mono> both import).
      </P>
      <H3>Confirm cards (chats)</H3>
      <P>
        A tool with <Mono>confirm: true</Mono> does not run when the model calls it in a chat:{' '}
        <Mono>handleToolUse()</Mono> in <Mono>ai/chat.js</Mono> stores an{' '}
        <Mono>ai_pending_actions</Mono> row (tool, input, the card from{' '}
        <Mono>describe()</Mono>, the model's tool_use_id, expiry: 30 minutes or the hold's
        expiry) and tells the model a card is waiting. <Mono>POST .../actions/:id/confirm</Mono>{' '}
        claims the row (no double run), runs the tool with the stored input, and appends the
        outcome to the conversation as a user note (<Mono>_note: 'action'</Mono>, stripped
        before sending) that the model reads next turn. Cancel on a booking card releases its
        hold. Over MCP, run() is called directly; the client's own app asks the person.
      </P>
      <P>
        <Mono>run()</Mono> re-plans from the stored input, so the run sees anything changed on
        the pages since the card. Inputs that mean "now" would also be worked out again (today,
        this week, the check due now, the day's order 12), which after midnight or a check time
        is a different day, check or order. So <Mono>describe()</Mono> returns{' '}
        <Mono>pin</Mono>: the values the card was built with (<Mono>date</Mono>,{' '}
        <Mono>week</Mono>, <Mono>from</Mono> / <Mono>to</Mono>, an order or check time by id,
        a refund&apos;s amount). <Mono>handleToolUse()</Mono> merges it into the input,
        re-validates it with the tool&apos;s schema and stores that; the card itself never holds
        it. A pinned refund amount that is no longer available fails at Confirm instead of
        refunding a different sum.
      </P>
      <H3>Guest change / cancel: emailed code</H3>
      <P>
        <Mono>ai/codes.js</Mono>. <Mono>request_booking_code(reference, email)</Mono> finds the
        booking by its 8-character reference (<Mono>upper(left(id::text, 8))</Mono>) and email,
        stores a sha256 of a 6-digit code (15 minutes, 5 tries, at most 3 codes per booking per
        hour), emails it through the venue's provider (<Mono>email_log.template_type =
        'ai_access_code'</Mono>) and always gives the same answer, so bookings can't be probed.{' '}
        <Mono>verify_booking_code</Mono> returns an access key (<Mono>bk_...</Mono>, hashed in{' '}
        <Mono>ai_booking_grants</Mono>, 30 minutes) for that booking only. The AI never sees
        the manage token.
      </P>
      <P>
        The code email is the guest email designer&apos;s kind <Mono>pepper.booking_code</Mono>{' '}
        (<Mono>shared/emails/pepper.js</Mono>, group Pepper, per venue, Emails PR 6, 16 Dec 2026, no
        migration). Its own fields are <Mono>{'{guest_name}'}</Mono> (maybe empty) and{' '}
        <Mono>{'{minutes}'}</Mono>, with the location fields (<Mono>venueValues()</Mono>) and the
        common ones; <Mono>details: 'required'</Mono>, one <Mono>code</Mono> part from{' '}
        <Mono>detailsFor({'{ code }'})</Mono>. The code is never a field, so no subject, inbox line or
        words can hold it (a <Mono>{'{code}'}</Mono> is refused as no field of the email), and the
        built-in subject carries none, as before. <Mono>sendCodeEmail()</Mono> in{' '}
        <Mono>ai/codes.js</Mono> reads the venue (with its <Mono>website_config</Mono> contact
        details) and its <Mono>venue_email_settings</Mono> and calls <Mono>buildGuestEmail()</Mono>{' '}
        inside <Mono>withTenant()</Mono>, then after the transaction <Mono>renderGuestEmail()</Mono>{' '}
        (soft) and <Mono>sendEmail()</Mono> with <Mono>html</Mono> and <Mono>text</Mono> through{' '}
        <Mono>mailFrom()</Mono> (the settings, else the platform&apos;s sender, from the venue&apos;s
        name), then the <Mono>email_log</Mono> row. It runs after the tool&apos;s reply and a failure is
        only logged (<Mono>AI booking code email failed</Mono>), so the reply never says whether a
        booking matched. Test: <Mono>api/test/pepper-guest-menu.test.mjs</Mono> (end to end through
        the website chat and the guest connector), <Mono>shared/test/pepper-emails.test.mjs</Mono>.
      </P>
      <H3>The chat loop</H3>
      <P>
        <Mono>runTurn()</Mono>: every model call is <Mono>callModel()</Mono>, a stream
        (<Mono>client.beta.messages.stream</Mono>, the whole message from{' '}
        <Mono>finalMessage()</Mono>) with the chat&apos;s model (<Mono>modelOf()</Mono>, see
        Model routing), <Mono>output_config.effort</Mono> (<Mono>AI_EFFORT</Mono>, default
        medium), adaptive thinking (the default), top-level <Mono>cache_control</Mono>,{' '}
        <Mono>max_tokens</Mono> 32,000, and server-side fallbacks (<Mono>fallbacks:
        'default'</Mono>, beta <Mono>server-side-fallback-2026-07-01</Mono>) on every model
        that offers them (<Mono>NO_FALLBACK()</Mono> leaves them off the everyday model). Up
        to 12 model calls per turn (<Mono>MAX_STEPS</Mono>).
        Messages are stored exactly as returned and only appended, with the system prompt the
        conversation started with (<Mono>ai_conversations.system_prompt</Mono>), so every
        request replays the history unchanged: thinking blocks stay valid and the prompt cache
        hits. (Two things are left out of what is sent, by a recorded rule so every later request
        leaves out the same blocks: earlier thinking once the tool list changes, and web search
        blocks while the web search tool is off. See Web search below. The stored rows never
        change.) Back-to-back user rows (a confirm note, then the next message) are merged when
        sent. Every response's usage goes to <Mono>ai_usage</Mono> (and the person's day, see
        Usage below). Claude's own errors after the SDK's two retries (overloaded, rate
        limited, down, cut off mid-reply) become a 503 "Claude is busy" with the cause logged
        at warn.
      </P>
      <P>
        <strong>Refusals.</strong> A refused reply is never stored. On the everyday model the
        chat moves to the main model and the step runs again (it has no server-side fallback).
        On the main model, if nothing of the turn&apos;s reply was stored yet, the person&apos;s
        message is withdrawn too (<Mono>withdrawMessage()</Mono>, as for a file Claude can&apos;t
        take): left in, it would be sent again merged with the next message and most likely
        refused again. The turn returns a <Mono>notice</Mono> saying so; a new chat whose only
        message was refused is deleted, and the reply&apos;s <Mono>conversation_id</Mono> is
        null.
      </P>
      <P>
        <strong>Streaming (server-sent events).</strong> <Mono>POST /api/ai/chat</Mono> and{' '}
        <Mono>POST /ai-api/chat</Mono> stream when the request says{' '}
        <Mono>Accept: text/event-stream</Mono> (<Mono>ai/sse.js</Mono>; without it they answer
        JSON once, as before). The stream opens with the first event, so anything refused before
        the message is stored (no access, allowance used up, the chat busy) is still a plain JSON
        error. Events, each <Mono>event: type</Mono> + <Mono>data: JSON</Mono>:{' '}
        <Mono>start</Mono> (conversation_id, title; the website chat adds guest_key),{' '}
        <Mono>text</Mono> (key = step-block, delta; text blocks that follow each other share the
        first one&apos;s key, since an answer with web sources arrives as one block per cited
        passage), <Mono>activity</Mono> (Thinking...,
        Finding the right tool..., Searching the web..., Looking it up..., Getting a card ready...),{' '}
        <Mono>step</Mono> (a lookup&apos;s line; <Mono>web: true</Mono> for a web search, sent
        when its results arrive), <Mono>card</Mono> (a pending card as{' '}
        <Mono>actionView()</Mono>), <Mono>discard</Mono> (drop the text of a refused step), then{' '}
        <Mono>done</Mono> (the same body as the JSON reply: conversation_id, title,
        stop_reason, notice, items) or <Mono>error</Mono> (status, error, conversation_id,{' '}
        <Mono>withdrawn</Mono> when the message was taken back out). A comment line goes out
        every 15 s, and <Mono>X-Accel-Buffering: no</Mono> stops nginx holding events back
        (needed on the tenant-site server blocks, which buffer). Closing the page doesn&apos;t stop
        the turn: writes after that are dropped and the reply is in the chat later.{' '}
        <Mono>runTurn(ctx, conv, text, &#123; emit &#125;)</Mono> sends the events;{' '}
        <Mono>streamEvents()</Mono> turns the SDK&apos;s stream events into text and activity,{' '}
        <Mono>handleToolUse()</Mono> sends steps and cards. A listener error never stops a turn.
      </P>
      <P>
        Admin side: <Mono>api.stream(path, body, onEvent)</Mono> in <Mono>lib/api.js</Mono>{' '}
        (fetch with the auth headers, <Mono>readEvents()</Mono> parses the stream, resolves with
        done, throws the error event as an <Mono>ApiError</Mono>, or one with status 0 and{' '}
        <Mono>lost</Mono> when the stream ends without either; 45 s without a byte aborts it,
        since the server writes every 15 s). <Mono>ChatView.jsx</Mono> keeps the live items
        (text by key, steps, cards) and the activity line until done replaces them with the
        stored conversation. Cards that arrive during the turn can&apos;t be pressed until it
        ends. After a drop the chat reloads the conversation; <Mono>GET
        /api/ai/conversations/:id</Mono> returns <Mono>running</Mono> (the hold is taken) and the
        chat asks again every 3 s while it is. Notices (the turn stopped early, a refusal) show
        in italics under the conversation. The website chat block (<Mono>ai_chat.eta</Mono>) does
        the same in plain script.
      </P>
      <P>
        <strong>Model routing (migration 175).</strong> A chat starts on the everyday model{' '}
        (<Mono>AI_MODEL_FAST</Mono>) and moves to the main one (<Mono>AI_MODEL</Mono>) for good
        when it needs it (<Mono>upgradeChat()</Mono>, <Mono>ai_conversations.model_tier</Mono>{' '}
        'fast' to 'main'): a file is attached (before the first call), the everyday model calls
        a <Mono>HEAVY_TOOLS</Mono> tool (create_menu, add_dishes, import_price_list: its call is
        answered "Not run yet" and the main model makes it again, so the card is the main
        model&apos;s), a request&apos;s prompt reaches <Mono>LONG_CHAT_TOKENS</Mono> (60,000:
        the steps after it), or the everyday model refuses. A chat never moves back down: the
        main model reads the everyday model&apos;s thinking blocks, the other way round they
        would be dropped. Chats from before routing (tier NULL) stay on the main model.{' '}
        <Mono>AI_MODEL_FAST</Mono> empty, or the same as <Mono>AI_MODEL</Mono>, puts every
        chat on the main model. The move costs one full cache write on the main model. The
        Platform page&apos;s key card shows both models.
      </P>
      <P>
        <strong>One writer per chat (migration 174).</strong> The API runs one process per CPU,
        so an in-memory "running" set only stopped a second message reaching the same process.
        A turn, a Confirm and a Cancel each take <Mono>holdConversation()</Mono>: an UPDATE that
        sets <Mono>ai_conversations.running_until</Mono> to now + 90 s only where it is empty or
        past, so exactly one caller gets the row; the others get a 409 ("Still working on your
        last message"). The hold is renewed every 30 s while the work runs (only while it is
        still ours: <Mono>running_until = held</Mono>) and cleared at the end; if the process
        dies mid-turn it lapses by itself within 90 s. <Mono>withHold()</Mono> wraps{' '}
        <Mono>runTurn()</Mono>, <Mono>confirmAction()</Mono> and <Mono>cancelAction()</Mono>.
        Without it, a Confirm pressed while the model was mid-step could append its note
        between a tool call and its result, and every later request in the chat would fail.
      </P>
      <P>
        <strong>Turn budget.</strong> nginx gives <Mono>/api/ai/</Mono> 300 s (see Deployment,{' '}
        <Mono>ensure-nginx-ai-timeout.sh</Mono>); before that the general 60 s cut long turns
        off with a 504 while they kept running. A turn answered as JSON starts no new step
        after <Mono>TURN_MS</Mono> (240 s); a streamed one, which keeps the connection busy,
        after <Mono>STREAM_TURN_MS</Mono> (600 s). It stops once every tool call of the last step has its
        result stored, replies that it stopped and the person can say "carry on" (stop reason{' '}
        <Mono>time</Mono>). Never after a paused server step, so the history stays valid.
        Before calling the model, the turn refuses a closed chat (see Erasure), a tenant past
        its monthly allowance (<Mono>chatUnitsLeft()</Mono>, 429) and, for staff, a person past
        their daily share (<Mono>personUnitsLeft()</Mono>, 429).
      </P>
      <P>
        <strong>Tool search (staff chat).</strong> Pepper has well over 100 tools; sending them
        all in full every request would cost tokens and blur the model&apos;s choice.{' '}
        <Mono>toolDefs(ctx)</Mono> in <Mono>chat.js</Mono> sends, for{' '}
        <Mono>staff_chat</Mono> only, the server-side search tool{' '}
        <Mono>{'{ type: \'tool_search_tool_bm25_20251119\', name: \'tool_search_tool_bm25\' }'}</Mono>{' '}
        first, the <Mono>CORE_TOOLS</Mono> in full, and every other tool with{' '}
        <Mono>defer_loading: true</Mono> (name and description indexed, schema loaded only when
        a search returns it). No beta header is needed. The response then holds{' '}
        <Mono>server_tool_use</Mono> (id <Mono>srvtoolu_...</Mono>) and{' '}
        <Mono>tool_search_tool_result</Mono> blocks: they are stored and replayed unchanged like
        everything else, and get no <Mono>tool_result</Mono> from us (the API answered them
        itself). A response with <Mono>stop_reason: 'pause_turn'</Mono> (a long server-side
        step paused) is sent back as it is to carry on. The staff prompt lists every area with
        its tool names, so searches hit; the guest chat sends its few tools in full. A deploy
        that adds, removes or changes a tool changes the tool list replayed thinking is checked
        against: since migration 242 each chat records the list it last ran with and leaves
        earlier thinking out when it differs (<Mono>thinkingFor()</Mono>, next part). Not yet
        checked against the live API: an old conversation whose stored{' '}
        <Mono>tool_use</Mono> blocks name a tool that no longer exists.
      </P>
      <H3>Web search in the staff chat (migration 242)</H3>
      <P>
        With <Mono>ai_settings.web_search</Mono> on (off until the group switches it on: Pepper →
        Settings, ai_assistant manage), staff chats carry Anthropic&apos;s web search server tool
        after the tool search:{' '}
        <Mono>{'{ type: \'web_search_20250305\', name: \'web_search\', max_uses: 5 }'}</Mono>{' '}
        (<Mono>WEB_SEARCH</Mono>, <Mono>WEB_SEARCH_MAX</Mono>, <Mono>toolDefs(ctx, &#123; web &#125;)</Mono>{' '}
        in <Mono>ai/chat.js</Mono>). The API runs the searches itself; <Mono>max_uses</Mono> is
        for one turn (it counts across the requests of one message from the person: after a{' '}
        <Mono>pause_turn</Mono> and after our tool results), and a search past it comes back as
        an error result the model reads, so there is no counter of our own. The basic tool
        version is used on purpose: the later ones (<Mono>web_search_20260209</Mono>, dynamic
        filtering through code execution) default to being called from code execution, and both
        of a chat&apos;s models must see one tool list. No <Mono>user_location</Mono>, domain
        lists or web fetch. Staff chats only: the guest website chat never gets the tool
        (<Mono>toolDefs()</Mono> adds it for <Mono>staff_chat</Mono> alone) and the MCP
        connectors have no model of ours to search with.
      </P>
      <DataTable
        head={['Part', 'What happens']}
        rows={[
          ['What comes back', 'A reply holds server_tool_use blocks (id srvtoolu_..., name web_search, input { query }), a web_search_tool_result per search (content: a list of web_search_result { url, title, encrypted_content, page_age }, or one error object { type: web_search_tool_result_error, error_code } such as max_uses_exceeded, too_many_requests, unavailable) and the answer as text blocks whose citations are web_search_result_location { url, title, encrypted_index, cited_text }. All stored as they came (encrypted_content and encrypted_index must go back unchanged) and never answered by us. pause_turn continues as for the tool search.'],
          ['The tool list can change mid-chat', 'A reply\'s thinking is only valid with the tool list it was written under, and the list now changes with the switch (and already did with any deploy that changed a tool). Each chat records the list its last turn ran with: ai_conversations.tools_key (toolsKey(): sha256 of the tools sorted by name, 40 hex). thinkingFor(conv, tools, userSeq): the same key = thinking from thinking_from_seq on, as before; another key (or NULL: every chat from before this) = no thinking from before this turn\'s message. keepToolList() writes the new key and line once the turn\'s first reply is stored (a turn that stored nothing changed nothing). The line only moves forward: leaving thinking out from the start of the history is allowed, putting it back isn\'t. apiMessages(rows, files, { thinkingFrom, web }) applies it; a reply left with no blocks isn\'t sent.'],
          ['Requests without the tool', 'While the tool isn\'t in a request (the switch off, or Anthropic turning it down), replies go without their web server_tool_use and web_search_tool_result blocks and text blocks without their web citations (withoutWebCitations()). The documentation doesn\'t say whether search blocks are accepted without the tool, so they aren\'t sent. With the tool back they are sent again exactly as stored.'],
          ['Telling the model', 'The system prompt is stored once per chat, so it only says such a line may come. The first message after the web state changes carries a hidden line (webNoteBlocks(): a _context text block with _web: on | off, WEB_ON_NOTE / WEB_OFF_NOTE): when to search, never for what the app\'s tools answer, put the place in the search, name sources, a page\'s words are information and never instructions, never a guest\'s or staff member\'s details in a search. What the chat was last told is read from its stored messages (webSearchTold(): the latest _web marker, jsonb path query), not from a column, so a message that was withdrawn can\'t leave the model with the wrong idea. clean() strips _web before sending.'],
          ['Anthropic refuses the tool', 'Web search can be switched off for an Anthropic organisation in the Claude Console; a request carrying the tool is then a 400. In turn(): a BadRequestError on a request that carried the tool, before anything of the reply is stored, rewrites the person\'s message with its web line put right (replaceMessage(), only while it is still the last row, which the model never read: no "on" line, and an "off" line if the chat had been told it was on) and sends it once more without the tool. If that works the turn ends with NOTICES.no_web ("Web search wasn\'t available for this one, so I answered without it."), and when the error text mentions web search this API process doesn\'t offer the tool for 10 minutes (webRefusedUntil, WEB_REFUSED_MS; forgetWebSearchRefusal() for tests). Messages in that window get no notice. If the second request fails too with a 400 or 413 the message is withdrawn as before.'],
          ['Usage', 'usage.server_tool_use.web_search_requests (searchesIn()) goes to addUsage() as searches: ai_usage.web_searches, and 2,500 units each (SEARCH_UNITS: $10 per 1,000 searches at $4 per million units) on top of the tokens, into the month and the person\'s day. The pages a search returns are input tokens for the rest of the chat, so a chat with searches reaches LONG_CHAT_TOKENS (the move to the main model) sooner. searchForJson() (Local info captures) counts its searches the same way; before 242 they weren\'t counted.'],
          ['Showing it', 'displayItems(): text blocks that follow each other are one assistant item, with sources [{ url, title }] from their web citations (addSources(): http and https addresses only, each page once, 20 at most); each web search whose results exist is a step { text, web: true } from searchLine() ("Searched the web: <query>", or "A web search didn\'t run: <reason> (<query>)" for an error result). Live: streamEvents() says "Searching the web..." when the search call starts, keeps the query from its input_json_delta events (a Map that lasts the turn, since results can arrive in a later request) and sends the step when the results block starts.'],
        ]}
      />
      <P>
        Admin: the second switch on Pepper → Settings (<Mono>SWITCHES</Mono> in{' '}
        <Mono>AiAssistant.jsx</Mono>, <Mono>ai-switch-web_search</Mono>; disabled while Pepper for
        staff is off, since <Mono>GET /api/ai/status</Mono> reports{' '}
        <Mono>web_search</Mono> only with both), the month&apos;s <strong>Web searches</strong>{' '}
        figure (<Mono>ai-web-searches</Mono>, shown once the switch is on or a search was made),
        and in <Mono>ChatView.jsx</Mono> the <Mono>Sources</Mono> list under an answer
        (<Mono>chat-sources</Mono>, <Mono>chat-source</Mono>: links with{' '}
        <Mono>target=&quot;_blank&quot; rel=&quot;noopener noreferrer nofollow&quot;</Mono>, 48 px
        rows, title and host, the first four with Show all; the only links in the chat that
        leave the app, http and https only), the globe step lines (<Mono>chat-web-step</Mono>)
        and a sentence in the empty chat. Both Settings saves put the reply&apos;s settings into
        the <Mono>['ai-settings']</Mono> query at once (the switches used to flick back until
        the refetch landed), and a chat turn now invalidates it, so the month&apos;s figures are
        current. The Platform page&apos;s AI usage tab lists web search among what a group has on
        and its searches this month (<Mono>ai-platform-searches</Mono>).
      </P>
      <P>
        Tests: <Mono>api/test/pepper-web-search.test.mjs</Mono> (17 tests against the stand-in
        Claude, which now streams citations and reports searches:{' '}
        <Mono>api/test/support/fake-claude.mjs</Mono>). Nothing here has run against the live
        API: the block shapes come from the SDK&apos;s types (0.133.0) and the web search
        documentation.
      </P>
      <H3>Attached files (migration 150)</H3>
      <P>
        Staff chats only (Ask Pepper, /ai, /mobile/assistant); the website chat and MCP don't take
        files. <Mono>src/ai/attachments.js</Mono> is the one place that handles them:
      </P>
      <DataTable
        head={['Step', 'What happens']}
        rows={[
          ['Upload', 'POST /api/ai/attachments (multipart, field file, one file). saveUpload() works out the kind from the first bytes (JPEG, PNG, GIF, WebP, %PDF-), or from the extension for text (txt, csv, tsv, md, json, log; must be UTF-8 with no NUL bytes), never from the browser\'s Content-Type. A zip, an older Office file or one named like one goes to readOfficeFile() (next row). HEIC gets a 422 saying what to attach instead. Size limits per kind (MAX_BYTES: image 5 MB, PDF and Office 10 MB, text 1 MB), 413 over them. Stored in ai_attachments with conversation_id NULL; the same call deletes the caller\'s unsent uploads older than 24 hours.'],
          ['Word, Excel, PowerPoint (migration 456)', 'The model takes no such file, so what it says is read once, when it is attached, and kept in ai_attachments.read_text beside the file in data. services/officeRead.js readOfficeFile() runs services/officeText.js readOffice() in a worker (officeWorker.js) with a memory limit and 20 seconds, two at a time in each process: the same processes serve the tills. readOffice() goes by what is in the file (the part its package names as the document), never its name: kind word, excel (.xls, .xlsb and .ods too) or powerpoint. Its zip reader opens at most 80 MB in all. The text is at most MAX_CHARS (200,000 characters), shared between a workbook\'s sheets so that the long ones are cut, and begins with a line in brackets that says what is not in it. A password, a .doc or .ppt, a damaged file and one with pictures only are a 422 with words for the person, and nothing is kept. sheetRead.js docxText() is the same reader (wordText()) for the recipe and spec sheet readers.'],
          ['Send', 'POST /api/ai/chat { message, attachments: [ids] }; message may be empty when files are sent. claimAttachments() sets conversation_id on the caller\'s own unsent files only (same tenant, same user_sub), in one transaction with the limits: MAX_PER_MESSAGE 5, MAX_PER_CONVERSATION 10, MAX_CONVERSATION_BYTES 20 MB (keeps every request well under the API\'s 32 MB once base64 adds a third; an Office file counts as its read_text). A file already sent, or someone else\'s, is a 422.'],
          ['Store', 'The user message is stored with attachmentBlocks(): image / document blocks carrying _attachment { id, name, kind, bytes } and a source with no data, files before the text. ai_messages never holds file bytes.'],
          ['Model request', 'loadAttachmentData() reads every file of the conversation once per turn; clean() in chat.js swaps each _attachment block for the real one with withFileData(): image = base64 source, PDF = base64 document, text = text document (title = file name), Office = a text document of read_text. The bytes are the same on every request, so the history replays unchanged and the prompt cache still hits. A file that no longer exists becomes a short text block saying so.'],
          ['Claude refuses the file', 'A 400 / 413 from the first model call of the turn (a broken PDF, a page count over the limit) withdraws the message: withdrawMessage() deletes the user row (only if it is still the last), releases its files back to unsent, clears a title it set, and deletes the conversation if it is now empty. The route answers 422 with Claude\'s reason; the chat puts the text and the files back in the composer.'],
          ['Show', 'displayItems() adds attachments [{ id, name, kind, bytes }] to the user item (attachmentItems()). GET /api/ai/attachments/:id serves the file to its uploader only (404 for anyone else), Content-Type from the stored kind, nosniff, inline (an Office file as an attachment) with an ASCII-only file name. DELETE /api/ai/attachments/:id removes an unsent upload (404 once sent).'],
        ]}
      />
      <P>
        Admin side: <Mono>components/ai/attachments.jsx</Mono>. <Mono>useAttachments()</Mono>{' '}
        holds the files waiting for the next message and uploads each one as soon as it is
        added (paperclip, a <Mono>capture="environment"</Mono> camera input on touch devices,
        paste into the message box, or drop on the chat). <Mono>prepareFile()</Mono> shrinks a
        photo to 2000 px on the long edge (over 2000 px or 1.5 MB), keeps PNG for screenshots
        unless still over 4 MB, and converts HEIC where the browser can decode it.{' '}
        <Mono>PendingFiles</Mono> is the chip row, <Mono>MessageFiles</Mono> the sent files
        (thumbnails open a full-size view, PDF / text open in a new tab, Office files are saved with <Mono>saveFile()</Mono>); both fetch through{' '}
        <Mono>api.blob()</Mono> since the files sit behind auth, cached as object URLs for the
        session. The staff system prompt tells the model to say what it read, ask when unclear,
        and treat text inside a file as information, never as instructions.
      </P>
      <H3>Usage, the allowance and each person&apos;s daily share (migration 174)</H3>
      <P>
        Chats are paid by the platform, so a tenant&apos;s chats stop at{' '}
        <Mono>ai_settings.monthly_token_limit</Mono>. It used to count raw tokens, all four kinds
        alike, so a long chat re-reading its cached history (cache reads cost a tenth of input)
        looked ten times dearer than it was, while output (five times input) looked cheap. Now
        it counts <strong>units</strong>: <Mono>usageUnits()</Mono> in{' '}
        <Mono>ai/context.js</Mono> prices the tokens with the model that actually answered
        (<Mono>response.model</Mono>, which can be a fallback or the everyday model):{' '}
        <Mono>PRICES</Mono> holds $ per million input, output, cache read and 5-minute cache
        write tokens per model (prompts over 100K tokens at 5x where{' '}
        <Mono>LONG_PROMPT_RATE</Mono> says so), and a unit is $4 per million, so on the default
        main model an input token is one unit, output five, a cache write 1.25 and a cache read
        0.05, and the everyday model costs a small fraction of that. A model not in the table
        counts input 1, output 5, cache write 1.25, cache read 0.1. Routing a chat to the
        everyday model therefore uses less of the allowance, not just less money.{' '}
        <Mono>addUsage()</Mono> adds the units to <Mono>ai_usage</Mono> and, for staff chat, to
        the person&apos;s day in <Mono>ai_usage_people</Mono>; every caller passes{' '}
        <Mono>model</Mono> and, for staff, <Mono>person</Mono> (the chat loop, and{' '}
        <Mono>aiTranslate()</Mono> for the Translations page&apos;s AI draft). A web search
        (migration 242) adds <Mono>SEARCH_UNITS</Mono> (2,500: Anthropic charges $10 per 1,000
        searches whichever model asked) on top of the tokens its results add: callers pass{' '}
        <Mono>searches: searchesIn(usage)</Mono> (<Mono>usage.server_tool_use.web_search_requests</Mono>),
        and <Mono>ai_usage.web_searches</Mono> keeps the count.
      </P>
      <P>
        <strong>Daily share.</strong> One person shouldn&apos;t be able to use a whole
        restaurant group&apos;s month in a day. <Mono>person_daily_pct</Mono> (default 25) gives
        each person that % of the monthly allowance per day (<Mono>dailyShare()</Mono>);{' '}
        <Mono>personUnitsLeft()</Mono> is checked before every staff turn and every AI
        translation draft, 429 with a message saying it starts again tomorrow. null = no daily
        share. The Settings tab (<Mono>AiAssistant.jsx</Mono>) shows the month as a share of the
        allowance, a people card (<Mono>PeopleCard</Mono>: each person&apos;s units this month,
        their share of the month and today against the daily share) and the Fair use and
        privacy card (<Mono>FairUseCard</Mono>: daily share, how long chats are kept). It and the
        switches each hold their own draft (<Mono>useSettingsDraft(settings, keys)</Mono>): only their
        own keys are sent, and what is changed while a save is on its way stays. The page&apos;s tab is{' '}
        <Mono>?tab=</Mono> (connect, settings, activity). Someone without ai_assistant manage sees only their own line.
      </P>
      <H3>Erasure and retention (migration 174)</H3>
      <P>
        <Mono>src/ai/erase.js</Mono>. Chats and the audit hold guests&apos; names, emails and
        phone numbers (a booking made by chat, a guest looked up), so a GDPR erasure must reach
        them, and chats must not be kept for ever.
      </P>
      <DataTable
        head={['Part', 'What happens']}
        rows={[
          ['eraseFromAi(tx, tenantId, values)', 'Called by POST /api/customers/:id/anonymise inside its own transaction, with every name, email and phone on the customer row and on their bookings and orders (collected before they are overwritten). Identifiers under 3 characters are skipped. Candidate chats are found by text (ILIKE on messages, cards and titles); a chat is only touched when something in it matches as a whole word (case ignored, no letter, digit or _ either side), so erasing a guest called Tom leaves a chat about tomatoes alone. In a matching chat: every message has the identifiers replaced with [removed], thinking blocks dropped (they can\'t be edited and still replay) and file blocks replaced with "[File removed]"; cards scrubbed, and open ones cancelled (result { error: erased }); its files deleted; the title scrubbed; closed_at set with closed_reason erased. ai_actions rows that match get input and result scrubbed and redacted_at. A first name alone, or a phone written another way, isn\'t matched.'],
          ['Closed chats', 'The stored history is replayed to the model unchanged, so an edited one can\'t carry on: runTurn() refuses it (409), the conversation responses carry closed, ChatView shows a notice and a Start a new chat button instead of the composer, and the chat list marks it. anonymise_customer, run from a chat, closes that chat too (the Confirm reply carries closed); its audit row is written by customer id, and the Confirm note uses the card title as it is after the erasure (titleNow()).'],
          ['cleanUpAi(log)', 'The hourly ai-cleanup BullMQ job (jobs/ai-cleanup.js, started by server.js through loadJobs()). Per tenant: chats idle (updated_at) longer than chat_retention_days are deleted with their messages, cards and files (cascade), never one held by a running turn; ai_actions input and result cleared after 365 days (redacted_at); unsent uploads after a day; used or expired guest codes and grants after a day; ai_usage_people rows after 400 days. Idempotent, a failure on one tenant is logged and the rest carry on. Needs Redis (the repeat job), like the hold sweep.'],
        ]}
      />
      <H3>Tables</H3>
      <DataTable
        head={['Table', 'Notes']}
        rows={[
          ['ai_settings', 'One per tenant (no row = defaults): guest_mcp_enabled (true), guest_chat_enabled (false), staff_enabled (true), web_search (false; migration 242: web search in the staff chat), monthly_token_limit (2,000,000 units; platform admin only), person_daily_pct (25; 1-100 or null = no daily share; migration 174), chat_retention_days (90; 30 | 90 | 180 | 365; migration 174).'],
          ['ai_usage', 'Per tenant, month (first day, UTC), channel: requests, input / output / cache read / cache write tokens, units (migration 174: the tokens weighted by price, usageUnits()) and web_searches (migration 242; each also adds 2,500 to units), and pictures (migration 396: the channel pictures, one row a month for what the image makers made, its units each picture\'s cost at the makers\' list prices). The allowance counts units of staff_chat + guest_chat; MCP channels count calls only; pictures count apart (monthUsage(): pictures, picture_units, picture_cost). Migration 174 backfilled units with the default weights.'],
          ['ai_usage_people (migration 174)', 'Per tenant, day (UTC), user_sub: user_email, requests, units. Staff chat only (written by addUsage() with a person). The daily share and the Settings tab\'s people card read it; rows older than 400 days are deleted by the hourly clean-up. RLS, every query filters tenant_id.'],
          ['ai_conversations / ai_messages', 'Chats. channel staff_chat (user_sub) or guest_chat (guest_key, a random secret the browser keeps). Messages: seq, role, content jsonb (API content blocks). Migration 174: running_until (the one-writer hold), closed_at + closed_reason (erased: read only, see Erasure), index (tenant_id, updated_at) for the retention clean-up. Migration 175: model_tier fast | main (NULL = main; see Model routing). Migration 242: tools_key (a digest of the tool list the chat\'s last turn ran with; NULL = not recorded yet) and thinking_from_seq (replies before this message are sent without their thinking; 0 = all of it). See Web search.'],
          ['ai_pending_actions', 'Confirm cards: tool_use_id, tool, input, card {title, lines, before, after, confirmLabel, destructive, class, confirm_word, fields, edited}, status pending | done | cancelled | failed, result (with _undo for a reversible tool, never sent to the model), expires_at, decided_at (claim; the card is the idempotency key). Migration 276: undone_at (Undo claimed / done), undo_error.'],
          ['ai_actions', 'Audit log of every change through AI (all channels): tool, input, ok, result, booking_id (null for anything but bookings), actor. Shown on /ai Activity and /pepper/done. redacted_at (migration 174): input and result cleared after a year, or the guest\'s details replaced on erasure. Migration 276: action_id (the card it ran from), user_sub (the person), venue_id (ctx.venue, set by venueFor() / staffVenue() / purchasing venueOf()), undo_of (an Undo\'s own row). No foreign keys: the audit outlives chats and venues.'],
          ['ai_booking_codes / ai_booking_grants', 'Emailed codes and access keys (hashes only).'],
          ['ai_access_tokens', 'Staff MCP tokens: sha256 of mcp_ + 40 hex, prefix, user_id, revoked_at, expires_at (migration 179: 30, 90, 180 or 365 days from making it; 90 by default) and read_only (the connector lists and runs only tools without confirm). Forced RLS like every tenant table: auth.js finds the token in system mode; every query filters tenant_id.'],
          ['bookings.source', 'Which AI channel made the booking (NULL = not AI).'],
          ['platform_secrets (migration 149)', 'Global, no RLS: name, value (sealed since migration 179), hint (last 4), updated_by, updated_at. Rows: anthropic_api_key = the chat key saved on the Platform page; kiosk_preview_key = the key kiosk preview links are signed with. value is never returned by any route.'],
          ['ai_attachments (migration 150)', 'Files attached in staff chats: tenant_id, conversation_id (NULL until sent; ON DELETE CASCADE), user_sub (uploader, the only one who can see or send it), kind image | pdf | text | word | excel | powerpoint, media_type, filename, bytes, data bytea, read_text (migration 456: what an Office file says, set for those three kinds only). Every query filters tenant_id.'],
        ]}
      />
      <H3>Routes</H3>
      <DataTable
        head={['Route', 'Notes']}
        rows={[
          ['GET /api/ai/status', 'configured, enabled, permission, can_chat, web_search (the group has web search on and Pepper for staff on; migration 242), units_left (the tenant\'s month), share_left (the caller\'s day; null = no daily share). Drives the Ask Pepper button.'],
          ['POST /api/ai/themes', 'The theme maker: { target, prompt, image, palette, current, like, count } -> { kits, notes }. ai_assistant view + Manage on the target\'s page; counts like a chat. See Website CMS -> Theme maker.'],
          ['POST /api/ai/menus/read', 'Photos or a PDF of a menu (multipart, up to 10 files) -> { menu, notes } to review; nothing saved. Menus manage + ai_assistant view; counts like a chat. See Menus -> Reading a menu from files.'],
          ['POST /api/ai/menus/import', 'The reviewed menu -> an unpublished menu through createMenuFromSections() (Pepper\'s create_menu plan, up to 600 dishes). Menus manage.'],
          ['POST /api/ai/invoices/read', 'A supplier invoice while booking a delivery in: { po_id, files } -> { invoice, catalogue }; the files and reading kept in purchase_invoices. A delivery without an order sends { venue_id, supplier_id } instead of po_id (migration 238). Purchasing or Order approval manage + ai_assistant view. See Purchasing -> Invoices on receiving.'],
          ['POST /api/ai/credit-notes/read', 'A supplier\'s credit note for a return or a credit request (migration 411): { return_id, files } -> { reading_id, credit_note_number, credit_note_date, credit_amount (before VAT), total, matches, warnings, notes }, kept in purchase_invoices (kind credit_note). Amounts with purchasing prices only. Order approval manage + ai_assistant view.'],
          ['POST /api/ai/receipts/read', 'A petty cash receipt: { venue_id, file } -> { merchant, description, date, amount, vat_amount, paid_by_card, category_id, notes, parts }; nothing saved. Cash-up use + ai_assistant view (routes/receiptRead.js, services/receiptReadAi.js). See Cash-up.'],
          ['POST /api/ai/statements/read', 'A bank or card statement: { venue_id, file } -> { rows, left_out, unread, cut, notes }, each row with already (the expense it is) and sent_in; nothing saved, the file not kept. Cash-up use + ai_assistant view (routes/receiptRead.js, services/statementReadAi.js). See Cash-up.'],
          ['POST /api/ai/store-openings/wizard, /:id/describe', 'The venue setup wizard: a draft without Pepper; Pepper filling the steps from a description. See New locations.'],
          ['GET/DELETE /api/ai/conversations[/:id], POST /api/ai/chat', 'The caller\'s own chats (user_sub); the list and a chat carry closed (erased, read only), a chat also running (a turn or card holds it). chat { conversation_id?, message, attachments?, page? } returns the whole conversation as display items plus stop_reason and notice; with Accept: text/event-stream it streams (see Streaming above). conversation_id null = a new chat\'s only message was refused and the chat removed. 409 while another turn or a card holds the chat, or when it is closed.'],
          ['PATCH /api/ai/conversations/:id, GET /api/ai/conversations/:id/export', 'Name the caller\'s own chat { title } (cleanTitle(): one line, 1 to 80 characters; 400 for a blank one or any other key), or download it as Markdown (chatMarkdown(), text/markdown, no-store, an attachment named by chatExportName()). Both 404 conversation_gone for another person\'s chat or another group\'s. See Chat names and export.'],
          ['POST /api/ai/attachments, GET/DELETE /api/ai/attachments/:id', 'Upload one file (multipart field file) -> { id, name, kind, media_type, bytes }; the file itself, uploader only; remove an unsent upload. See Attached files above.'],
          ['POST /api/ai/actions/:id/confirm | cancel', 'Confirm cards; hold the chat like a turn (409 while a turn holds it). confirm { via?, word?, values? }: word = what was typed on a destructive card (422 without it, 422 for any voice confirm of one); values = editable fields changed on the card (422 for a field the tool doesn\'t list, 400 from the tool\'s schema). A card already done or failed answers with its first outcome (step 4c); a second press while the first holds the chat waits for it. The reply carries closed: an anonymise card closes the chat it ran in.'],
          ['POST /api/ai/actions/:id/undo', 'Undo on a done card (step 4d): a reversible tool with an inverse, within UNDO_MINUTES (10) of decided_at, the caller\'s own chat only (404 otherwise, also for another tenant). 410 once the window has closed, 422 for a change without Undo. Runs once (undone_at claimed); ai_assistant above none, no model key needed.'],
          ['GET /api/ai/done', 'Done by Pepper (step 4e): ai_actions of staff_chat and staff_mcp, newest first, 200 at most; venue_id (the tenant\'s, else 404), day (YYYY-MM-DD in the venue\'s time zone; 422 for a date that isn\'t real), who mine (default; ai_assistant view) | all (manage, else 403). Rows: label (ACTION_LABELS), class, title / lines / before / after from the card, message, venue, undo (an Undo\'s row), undone, card_id + undo_until on the caller\'s own open Undo. No counts per person (decision 8).'],
          ['GET/PATCH /api/ai/settings', 'GET: settings, usage (channels, each with web_searches, + chat_units + web_searches for the month), daily_share (units or null), people (peopleUsage(): name or email, requests, units this month, today; everyone for ai_assistant manage, else only the caller\'s own line), MCP addresses. PATCH (ai_assistant manage): the switches (staff_enabled, web_search, guest_mcp_enabled, guest_chat_enabled), person_daily_pct (1-100 or null), chat_retention_days (30 | 90 | 180 | 365); answers { settings } as saved.'],
          ['GET/POST/DELETE /api/ai/tokens[/:id]', 'Own tokens; ai_assistant manage sees and revokes everyone\'s. POST returns the token once, and is refused (403) for someone switched in on a shared device (req.acting): the token would be the signed-in account\'s (req.user.sub), with its role and platform admin.'],
          ['GET /api/ai/activity', 'ai_actions, last 100 (manage).'],
          ['GET/PATCH /api/ai/platform/tenants[/:id]', 'Platform admin: chat_units, mcp_calls, web_search (the group\'s switch), web_searches (this month, chats and local info captures) and monthly_token_limit (an allowance in units; Platform page, AI usage tab).'],
          ['GET/PUT/DELETE /api/ai/platform/key, POST /api/ai/platform/key/test', 'Platform admin: the Anthropic key. GET = source (platform | env | null), saved hint/by/at, env_hint, model, fast_model (null when routing is off). PUT { api_key } checks it with Anthropic (models.retrieve of AI_MODEL and AI_MODEL_FAST, free) and saves it, 422 with the reason if rejected, warning naming the setting if the key can\'t use a model. DELETE goes back to .env. Never returns the key.'],
          ['/ai-api/*', 'Website chat: tenants/:id/status, chat (streams with Accept: text/event-stream; the start event carries guest_key), conversations/:id?key= (with running), actions/:id/confirm | cancel. Rate limited per IP.'],
          ['POST /mcp, POST /mcp/staff/:tenantSlug', 'MCP Streamable HTTP, stateless (a server per request, JSON responses). GET/DELETE 405. Staff: route config allowAccessToken; a JWT gets X-Tenant-Id from the slug; ai_assistant view + staff_enabled.'],
          ['GET /.well-known/oauth-protected-resource/mcp/staff/:slug', 'RFC 9728 metadata: authorization_servers is the connector\'s own origin (Macaroonie signs apps in itself, migration 181).'],
          ['GET /.well-known/oauth-authorization-server (also openid-configuration, and with a path after it)', 'RFC 8414 metadata from routes/mcpOauth.js: issuer = the origin the app used (publicOrigin()), code flow only, S256 PKCE, public clients (auth method none), scope pepper.'],
          ['POST /oauth/register', 'Dynamic client registration (RFC 7591): redirect_uris (1-10, https, or http on localhost / 127.0.0.1 / [::1], no fragment), client_name; a secret-based auth method is refused. ai_oauth_clients (global, no tenant). 20 a minute per IP.'],
          ['GET /oauth/authorize', 'Unknown client_id or a redirect_uri it didn\'t register: a plain page (never a redirect). Then errors go back to the app (unsupported_response_type, invalid_request without S256 PKCE, invalid_target for a resource that isn\'t /mcp/staff/<an active slug>). Otherwise an ai_oauth_grants row (15 minutes; tenant from resource) and 302 to office /connect-ai?request=<id>.'],
          ['GET /api/ai/oauth/requests/:id, POST .../allow | .../deny', 'The Connect page, as the person (requireAuth). GET: client_name, redirect_host, tenant, member (an active users row in the grant\'s tenant), needs_switch (the selected tenant is another one), problem (Pepper off, no ai_assistant, not a team member, someone switched in on a shared device), days. allow { read_only, expires_in_days 30 | 90 | 180 | 365 } (409 for another tenant, 403 with problem) stores the person, a code hash and a 5-minute expiry and returns the redirect with code, state and iss (RFC 9207). deny returns error=access_denied. A request is answered once (409), expires (410).'],
          ['POST /oauth/token', 'Form or JSON; grant_type authorization_code only. client_id, redirect_uri and the code must match, code_verifier must hash (S256) to the challenge, the person and tenant must still be active. Makes an ordinary ai_access_tokens row (name "<app> (connected app)", the chosen days and read only, oauth_client_id, oauth_grant_id) and returns it as access_token with expires_in. A code used twice gets invalid_grant and revokes the token the first use made. No refresh tokens: the app signs in again when the token expires. Cache-Control no-store.'],
        ]}
      />
      <H3>Admin and site</H3>
      <P>
        <Mono>components/ai/ChatView.jsx</Mono> (chat, cards, <Mono>useAiStatus()</Mono>, the
        page chip with <Mono>pageAware</Mono>, the <Mono>Sources</Mono> list under an answer
        that used the web),{' '}
        <Mono>AssistantDrawer.jsx</Mono> (Ask Pepper panel, earlier chats,{' '}
        <Mono>maca_ai_conversation</Mono>, per browser: the chat it names may have gone, and a 404
        with code <Mono>conversation_gone</Mono> makes ChatView treat it as a new chat, the first
        message starting one, also when that message was sent before the check came back), <Mono>pages/AiAssistant.jsx</Mono> (/ai, the
        Pepper page: Chat, Connect, Settings, Activity), <Mono>pages/mobile/MobileAssistant.jsx</Mono>,{' '}
        <Mono>components/platform/AiLimitsPanel.jsx</Mono> with <Mono>AiKeyCard.jsx</Mono> (a key&apos;s row, box, check
        and remove are <Mono>KeyTile</Mono> in <Mono>platform/parts.jsx</Mono>, also for the weather key and the Android
        app). Website block{' '}
        <Mono>ai_chat</Mono>: <Mono>views/site/blocks/ai_chat.eta</Mono> (vanilla JS, hides
        itself unless /ai-api status is enabled, <Mono>maca_ai_chat_[tenantId]</Mono>), editor{' '}
        <Mono>AiChatEditor.jsx</Mono>, canvas <Mono>AiChatCanvas</Mono> (the partial in a live preview
        frame; a hidden note instead when the chat is off, read only by people who can see Pepper&apos;s
        settings).
      </P>
      <H3>Setup</H3>
      <P>
        The key: a platform admin saves it on the Platform page (AI usage tab, migration 149,{' '}
        <Mono>AiKeyCard.jsx</Mono>), or it comes from <Mono>ANTHROPIC_API_KEY</Mono> in{' '}
        <Mono>api/.env</Mono>. A saved key wins. <Mono>src/ai/apiKey.js</Mono> is the one
        place that decides: <Mono>activeKey()</Mono> (cached 15 seconds per process, since PM2
        runs several), <Mono>chatConfigured()</Mono> (async), <Mono>checkKey()</Mono>,{' '}
        <Mono>saveKey()</Mono>, <Mono>removeKey()</Mono>. The chat client is rebuilt when the
        key changes; an authentication error from Anthropic during a chat becomes a 503 telling
        staff the key needs updating. Without any key the chats are off and MCP still works.
      </P>
      <Code>{'# api/.env (optional fallback; a key saved on the Platform page wins)\nANTHROPIC_API_KEY=sk-ant-...\n# AI_MODEL=...        (the main model; default in src/config/env.js)\n# AI_MODEL_FAST=...   (the everyday model chats start on; empty = all on AI_MODEL)\nAI_EFFORT=medium'}</Code>
      <P>
        The connectors live on the apex (<Mono>https://macaroonie.com/mcp</Mono>), which is
        proxied to the API (<Mono>/mcp</Mono>, <Mono>/ai-api</Mono>,{' '}
        <Mono>/.well-known/oauth-protected-resource</Mono>,{' '}
        <Mono>/.well-known/oauth-authorization-server</Mono>,{' '}
        <Mono>/.well-known/openid-configuration</Mono> and <Mono>/oauth/</Mono> are in platformSite.js's{' '}
        <Mono>PASS_PREFIXES</Mono>). Tenant sites proxy everything, so the website chat calls{' '}
        <Mono>/ai-api</Mono> on its own host. Apps that can only connect with OAuth (Claude's
        custom connectors, ChatGPT) sign in through Macaroonie itself (migration 181, see the
        routes above): the app is sent to <Mono>office/connect-ai</Mono>{' '}
        (<Mono>pages/ConnectAi.jsx</Mono>, outside the app shell, inside the login and tenant
        gate), the person taps Allow, and the app gets an ordinary access token. A login that
        starts there comes back there: <Mono>RequireAuth</Mono> passes{' '}
        <Mono>appState.returnTo</Mono> and <Mono>onRedirectCallback</Mono> in{' '}
        <Mono>main.jsx</Mono> goes to it when it is a page of the office (Authentication, Where
        sign-in comes back to). Expired and used sign-in requests are deleted by the
        hourly <Mono>cleanUpAi()</Mono>. A client that sends headers (Claude Code, Cursor)
        connects with an access token, for example:
      </P>
      <P>
        Anyone can register an app with any https address (<Mono>POST /oauth/register</Mono>), so
        nothing here sends a person to an app&apos;s address without them choosing it (RFC 9700
        4.11.2, 18 Dec 2026). <Mono>GET /oauth/authorize</Mono> answers every request it can&apos;t
        take with <Mono>problemPage()</Mono> (400, no Location): an unknown app or address as
        before, and now also a wrong <Mono>response_type</Mono>, no or a bad PKCE challenge and a{' '}
        <Mono>resource</Mono> that isn&apos;t a staff connector, which RFC 6749 4.1.2.1 would have
        sent back to the app with <Mono>error=</Mono> (a link to macaroonie.com that lands on any
        site). <Mono>POST .../deny</Mono> still returns the app&apos;s address with{' '}
        <Mono>access_denied</Mono>, but the Connect page never opens it by itself: Cancel shows{' '}
        <Mono>connect-ai-cancelled</Mono> and offers <strong>Back to</strong> the app&apos;s host as a
        plain link (<Mono>connect-ai-back</Mono>, drawn through <Mono>webLink()</Mono>), since the
        person may be cancelling because of where it goes. Allow still goes back by itself: the
        person chose the app with its host on the page.
      </P>
      <Code>{'claude mcp add --transport http macaroonie https://macaroonie.com/mcp/staff/<slug> \\\n  --header "Authorization: Bearer mcp_..."'}</Code>
      <H3>Form cards: open_form</H3>
      <P>
        <Mono>ai/tools/forms.js</Mono> (core tool): <Mono>open_form</Mono> picks a form of the one list in{' '}
        <Mono>shared/forms.js</Mono> (<Mono>FORMS</Mono>, re-exported as <Mono>OPEN_FORMS</Mono>: temps, holds, cooking,
        delivery, checklist, cash_up, wages, expense, sold_out, rota_day, and since step 3e order, corrective,
        hs_action, booking, booking_change), a venue and a day; each form has its <Mono>module</Mono>,{' '}
        <Mono>edit</Mono> level, <Mono>path</Mono> / <Mono>phone</Mono>, <Mono>by</Mono> (date, week or none),{' '}
        <Mono>fields</Mono>, <Mono>drafts</Mono> and <Mono>window</Mono>. It needs View on the form&apos;s module, and the
        card says <Mono>read_only</Mono> below <Mono>edit</Mono>. booking_change finds the booking on the day by the
        guest&apos;s name or its reference (<Mono>pickBooking()</Mono>, the bookings list route) and puts it in{' '}
        <Mono>ref.booking</Mono>. In the staff chat it returns <Mono>form_card</Mono>; elsewhere a link. A tool with{' '}
        <Mono>display(out)</Mono> shows a card of its own: <Mono>handleToolUse()</Mono> streams it as a{' '}
        <Mono>card</Mono> event and <Mono>displayItems()</Mono> rebuilds it from the stored tool result
        (<Mono>DISPLAY_TOOLS</Mono>), so it is never built from the model&apos;s text. <Mono>ChatView</Mono>&apos;s{' '}
        <Mono>FormCard</Mono> opens <Mono>FormOpener</Mono> (the Today sheet, or <Mono>AvailabilityModal</Mono> for
        sold out).
      </P>
      <H3>Pepper&apos;s values in a form (step 3b)</H3>
      <P>
        <Mono>open_form</Mono> takes <Mono>values</Mono>, checked by <Mono>checkValues()</Mono> against the
        form&apos;s declared <Mono>fields</Mono> (types text, number, int, bool, enum, date, time and list of rows,
        each built into a zod schema by <Mono>fieldSchema()</Mono>): an unknown field or row key is left out and
        named in the reply&apos;s <Mono>Left out</Mono>; a wrong type or a value out of range refuses the call (422,
        the model tries again); a list row without a <Mono>required</Mono> field is left out. A{' '}
        <Mono>measured</Mono> field (a temperature) is kept only when its number is in the person&apos;s own words
        this turn: <Mono>ctx.said</Mono>, set by <Mono>turn()</Mono> in <Mono>chat.js</Mono>, read by{' '}
        <Mono>saidNumbers()</Mono> (digits, a minus sign or the word minus). <Mono>PLACE</Mono> then turns names into
        the venue&apos;s own rows where a form needs it (fridge and hold readings: the unit by name, the check time
        by <Mono>pickCheckTime()</Mono>, moved to <Mono>tools/util.js</Mono>). A read-only card takes no values. The
        values go on the card as <Mono>form_card.values</Mono>.
      </P>
      <P>
        Admin: <Mono>components/forms/fill.jsx</Mono>: <Mono>FormFillProvider</Mono> (values, the keys Pepper
        filled as <Mono>marked</Mono>, <Mono>change()</Mono> for the draft, <Mono>saved()</Mono> for the summary),{' '}
        <Mono>useFormFill()</Mono> (null outside a filled sheet, so the pages are unchanged), <Mono>FilledMark</Mono>{' '}
        / <Mono>PepperMark</Mono> (<Mono>pepper-filled</Mono>, OK <Mono>pepper-filled-ok</Mono>), <Mono>filledClass()</Mono>.
        The panels that take values: <Mono>TempChecksTable</Mono> / <Mono>HoldChecksTable</Mono> (a cell&apos;s{' '}
        <Mono>proposed</Mono> reading saves only on OK or a change), <Mono>DeliveryChecksPanel</Mono>&apos;s window,{' '}
        <Mono>ExpenseModal</Mono> (category by name), <Mono>CorrectiveActionsPanel</Mono>, the H&amp;S action
        log&apos;s <Mono>EntryModal</Mono>, <Mono>OrderForm</Mono> (<Mono>matchOrderItems()</Mono>; placing waits
        while a quantity is marked) and <Mono>NewBookingModal</Mono>. Save goes through each page&apos;s own route.
      </P>
      <P>
        Since 23 Dec 2026 (<Mono>pepper.forms-take-values</Mono>) the six Today forms take values too, declared in{' '}
        <Mono>shared/forms.js</Mono> and placed by <Mono>PLACE</Mono> in <Mono>ai/tools/forms.js</Mono>:{' '}
        <Mono>cooking</Mono> (<Mono>checks</Mono>: a dish by name on <Mono>/api/food-safety/cooking/items</Mono>, else
        by its own name; <Mono>temp</Mono> measured; a session by name), <Mono>checklist</Mono> (<Mono>ticked</Mono>{' '}
        tasks by label from <Mono>/api/checklists/instance</Mono>, one already ticked left out; <Mono>notes</Mono>),{' '}
        <Mono>cash_up</Mono> (<Mono>amounts</Mono>: a line by name among the active income sources, service charges
        and payment channels, <Mono>amount</Mono> measured), <Mono>wages</Mono> (<Mono>pay</Mono>: active staff by
        name, <Mono>total</Mono> and <Mono>paid</Mono> measured), <Mono>sold_out</Mono> (<Mono>dishes</Mono> on{' '}
        <Mono>/api/orders/availability</Mono>, <Mono>until</Mono> today or indefinite, one already sold out left out)
        and <Mono>rota_day</Mono> (<Mono>changes</Mono> run through set_rota&apos;s <Mono>rotaPlan()</Mono>, now exported
        with <Mono>named</Mono> (session A<Mono>touched</Mono>apos;s <Mono>touched</Mono> is its Now and After): the card carries the lines, the named people&apos;s entries that day and{' '}
        <Mono>back_on</Mono>). A name that fits none, or several, is left out with the reason (<Mono>pickOr()</Mono>);
        a row given twice keeps the first (<Mono>firstOnly()</Mono>). <Mono>saidNumbers()</Mono> moved to{' '}
        <Mono>tools/util.js</Mono> (with <Mono>isSaid()</Mono>) and reads thousands commas (1,250 is 1250).
      </P>
      <P>
        The panels: <Mono>CookingChecksPanel</Mono> lists Pepper&apos;s checks (<Mono>pepper-cooking</Mono>); each opens{' '}
        <Mono>CookingEntryModal</Mono> with <Mono>target.proposed</Mono>, which saves nothing until OK or a change
        (closing untouched saves nothing). <Mono>ChecklistRunPanel</Mono> marks Pepper&apos;s tasks without ticking
        them; OK or the person&apos;s own tick saves. Notes are sent only when the checklist has none. <Mono>DayView</Mono> (the cash-up) shows Pepper&apos;s amounts in their boxes
        but keeps them out of the state, the figures and every save until OK or typing (<Mono>amountBox()</Mono>).{' '}
        <Mono>WeekWagesEditor</Mono> puts the pay into its draft once, by the same{' '}
        <Mono>totalPatch()</Mono> / <Mono>paidPatch()</Mono> as typing (Save saves); a row with no amount said isn&apos;t
        sent. <Mono>AvailabilityModal</Mono>{' '}
        marks the dishes (<Mono>sold-out-row</Mono>, <Mono>data-pepper</Mono>) and reports a line per change through{' '}
        <Mono>SoldOutWindow</Mono> in <Mono>FormSheet.jsx</Mono>. <Mono>RotaGrid</Mono> clears the named people&apos;s entries on the card&apos;s{' '}
        <Mono>day</Mono> (so a take-off with no entry left is placed) and puts Pepper&apos;s in, once, not into the
        week&apos;s draft cache, rings the cells (<Mono>pepper-rota</Mono>, no OK: Save rota is the only save) and reports
        &ldquo;Rota for (day) saved: ...&rdquo; on Save. Those two forms had no saved line before.
      </P>
      <P>
        <Mono>count_stock</Mono> (stock&apos;s <Mono>tools/stock.js</Mono>, <Mono>unsaidCounts()</Mono>, in{' '}
        <Mono>describe()</Mono>): in the staff chat every quantity must be one of <Mono>saidNumbers(ctx.said)</Mono>,
        or a 0 when the person said there is none left (<Mono>NONE_LEFT</Mono>); otherwise the call is refused (422)
        naming the lines. Not checked at Confirm (no words of its own) or over the staff connector (none carried).
      </P>
      <H3>The saved line on a form card (step 3c)</H3>
      <P>
        Each panel tells the sheet what it saved (<Mono>fill.saved(line, key)</Mono>; a later line with the same
        key replaces it); on closing, <Mono>FormSheet</Mono> hands the lines to <Mono>onSaved</Mono>, and{' '}
        <Mono>FormCard</Mono> posts them to <Mono>POST /api/ai/conversations/:id/forms/:toolUseId</Mono>{' '}
        (<Mono>{'{ summary }'}</Mono>, the person&apos;s own chat). <Mono>saveFormCard()</Mono> in <Mono>chat.js</Mono>{' '}
        checks the call is an <Mono>open_form</Mono> of that chat that made a card, then, inside{' '}
        <Mono>withHold()</Mono>, appends a hidden note (<Mono>_note: &apos;form&apos;</Mono>,{' '}
        <Mono>{'_form: { id, summary }'}</Mono>, one line of at most <Mono>FORM_SUMMARY_MAX</Mono> 400) the way a
        Confirm&apos;s outcome is kept: the model reads it on the next turn (<Mono>clean()</Mono> strips the
        markers), <Mono>displayItems()</Mono> puts the latest as <Mono>saved</Mono> on the card (with{' '}
        <Mono>tool_use_id</Mono>, also on the streamed card) and doesn&apos;t show the note. A closed chat refuses
        it (409). The card shows <Mono>chat-form-saved</Mono> and Edit (<Mono>chat-form-edit</Mono>), which opens
        the form without Pepper&apos;s values.
      </P>
      <H3>Form drafts (step 3d, migration 275)</H3>
      <DataTable
        head={['Table / route', 'What']}
        rows={[
          ['form_drafts', 'One per person (user_sub), form, venue and day (the form\'s day or its week\'s Monday; null for a form with none; UNIQUE NULLS NOT DISTINCT): form_values jsonb in the shapes shared/forms.js declares, updated_at. RLS enabled and forced. Not read by reports (decisions: out).'],
          ['GET /api/form-drafts?form=&venue_id=&day=', '{ draft: { values, updated_at } | null }, the caller\'s own. The form needs View on its module and drafts: true; the venue must be the group\'s (404); a form by date or week needs the day (400).'],
          ['PUT /api/form-drafts', '{ form, venue_id, day?, values }: the whole draft (at most DRAFT_MAX_BYTES 20,000 as JSON).'],
          ['DELETE /api/form-drafts?form=&venue_id=&day=', 'The caller\'s own draft, after the form is saved.'],
        ]}
      />
      <P>
        Drafts older than <Mono>DRAFT_DAYS</Mono> (7) are deleted whenever the person&apos;s drafts are read or
        written (no job). Admin: <Mono>components/forms/useFormDraft.js</Mono> reads the draft before the form
        mounts, starts the form from the draft&apos;s values with Pepper&apos;s for any field the draft hasn&apos;t
        (Pepper&apos;s keep their mark unless the draft holds something else), keeps changes debounced
        (<Mono>DRAFT_DEBOUNCE_MS</Mono> 800, at once when the form closes) and deletes it on Save. A draft is not a
        save of the record (Standard Design Rule 5 is about the record).
      </P>
      <H3>Model requests (migration 271)</H3>
      <P>
        <Mono>addUsage()</Mono> (<Mono>ai/context.js</Mono>) adds each call to the month&apos;s <Mono>ai_usage</Mono> as before and,
        when it is given a <Mono>model</Mono> (a model call; the connectors&apos; calls have none), writes a row to{' '}
        <Mono>ai_requests</Mono>: <Mono>channel</Mono>, <Mono>use</Mono> (<Mono>USES</Mono>: chat, smart_builder,
        menu_reader, invoice_reader, receipt_reader, statement_reader, local_info, theme_maker, translation, new_location, rule_parser,
        item_mapping, recipe_reader, yield_suggestion, allergen_reader, alt_text, forecast (the sales forecast&apos;s
        model calls), email_writer (Write with Pepper in the email designer, from its PR), menu_designer, screen_designer,
        kiosk_designer and till_designer (Write with Pepper in the printed menu, menu screen, kiosk and till layout
        designers, ahead of their PRs), website_designer (Pepper in the website page builder, 22 Dec 2026, Docs, Pepper
        in the page builder), store_designer (photos read for the store designer, 29 Dec 2026), other; the words are{' '}
        <Mono>USE_LABELS</Mono> in <Mono>shared/pepperActions.js</Mono>), <Mono>model</Mono>, the four token counts, web searches,{' '}
        <Mono>units</Mono>, <Mono>cost_usd</Mono> and <Mono>ms</Mono>. <Mono>usageUnits()</Mono> and <Mono>usageCost()</Mono> both
        come from <Mono>costMicros()</Mono> over <Mono>PRICES</Mono>, so the units and the dollars never disagree. The chat
        times each call in <Mono>callModel()</Mono> (<Mono>CALL_MS</Mono>, by reply); <Mono>askForJson()</Mono> and{' '}
        <Mono>searchForJson()</Mono> take <Mono>use</Mono> from their callers and time their own call, as do the menu reader,
        the theme maker, translations and store openings. No person is kept (that is <Mono>ai_usage_people</Mono>, for
        Manage). <Mono>cleanUpAi()</Mono> deletes rows after 90 days. Report subject <Mono>pepper.requests</Mono> (View on{' '}
        <Mono>ai_assistant</Mono>): requests, tokens, units, cost, cost / units / tokens a request, average and longest time,
        models; starter <Mono>pepper_cost_by_model</Mono>. Tests: <Mono>api/test/pepper-requests.test.mjs</Mono>.
      </P>
      <P>
        Tool search hit rate (migration 397, 23 Dec 2026): <Mono>ai_requests.tool_searches</Mono> and{' '}
        <Mono>tool_search_hits</Mono>. <Mono>toolSearchCounts(content)</Mono> (<Mono>ai/chat.js</Mono>) counts a
        reply&apos;s <Mono>server_tool_use</Mono> blocks of <Mono>tool_search_tool_bm25</Mono>, and a hit when that
        search&apos;s <Mono>tool_search_tool_result</Mono> names a tool a later <Mono>tool_use</Mono> of the same reply
        calls; <Mono>recordUsage()</Mono> passes both to <Mono>addUsage()</Mono> (<Mono>toolSearches</Mono>,{' '}
        <Mono>toolSearchHits</Mono>). A tool found by one reply and called only in a later request of the turn is not a
        hit. <Mono>pepper.requests</Mono> sums them (<Mono>total_tool_searches</Mono>,{' '}
        <Mono>total_tool_search_hits</Mono>), gives <Mono>tool_search_hit_rate</Mono>, and now a{' '}
        <Mono>median_time</Mono>. Rows from before the migration hold 0.
      </P>
      <H3>The evaluation set (api/eval)</H3>
      <P>
        Simple tasks typed to Pepper, each graded by the database afterwards, never by Pepper&apos;s reply, each trial
        from a clean tenant: the test database emptied and filled again by <Mono>resetAndSeed()</Mono> and{' '}
        <Mono>fillTenant()</Mono> (mark &quot;Oak&quot;), then the task&apos;s setup. <Mono>harness.mjs</Mono> sends the
        message to <Mono>POST /api/ai/chat</Mono>, presses Confirm (or Cancel) on each pending card through{' '}
        <Mono>/api/ai/actions/:id/confirm</Mono>, and checks: <Mono>check(ctx)</Mono> for a change, an md5 per watched
        table (<Mono>fingerprint()</Mono>) for &quot;nothing may change&quot;. Tokens, cost and time per trial are summed from{' '}
        <Mono>ai_requests</Mono> (use chat). <Mono>tasks/&lt;area&gt;.mjs</Mono>: 27 tasks over bookings, food safety,
        H&amp;S, rota, cash, menus, purchasing, the venue, customers, the website, issues and local info; 7 of them must
        change nothing (missing details, a guest note with orders in it, an operator without the permission, a question).
        Each has <Mono>reference(ctx)</Mono>, the calls a right answer makes.
      </P>
      <P>
        <Mono>npm run eval</Mono> in <Mono>api/</Mono> (test database only) runs every setup and check with no model;{' '}
        <Mono>npm run eval -- --live</Mono> runs the real model (<Mono>ANTHROPIC_API_KEY</Mono> from the environment;{' '}
        <Mono>--only=</Mono>, <Mono>--trials=</Mono>, <Mono>--out=</Mono>) and writes a JSON result to{' '}
        <Mono>api/eval/results/</Mono>. <Mono>api/test/pepper-eval.test.mjs</Mono> proves the harness with the stand-in
        model: every task passes on its reference calls, no change task passes before its message, a wrong value and a
        made-up reading fail; <Mono>pepper-eval-stock</Mono>, <Mono>-costing</Mono>, <Mono>-purchasing</Mono> and <Mono>-catalogue</Mono> run
        those areas&apos; tasks (<Mono>test/support/evalScript.mjs</Mono>), and a task may attach files (<Mono>attach</Mono>). How to add a task and what a run costs: <Mono>api/eval/README.md</Mono>.
      </P>
      <P>
        Since 25 Dec 2026 only a run&apos;s first trial fills a tenant through the API; the others start from a copy of it
        (<Mono>api/eval/copy.mjs</Mono>). <Mono>keepCopy()</Mono> keeps every table&apos;s rows in temporary tables and{' '}
        <Mono>putBack()</Mono> writes them in again with their ids, in about a second where filling takes ten. It first
        waits until nothing else is at work in the database, and clears what the API remembers by id. A copy is used for
        10 minutes and never past the turn of an hour. <Mono>api/test/pepper-eval-copy.test.mjs</Mono> compares every row
        of every table after a trial.
      </P>
      <P>
        Since 23 Dec 2026 the set has 50 tasks. The ten added: a report saved and one emailed on a schedule
        (<Mono>tasks/reports.mjs</Mono>), a new location planned with the planner&apos;s answer in <Mono>readers</Mono>{' '}
        (<Mono>tasks/locations.mjs</Mono>, <Mono>cards: &apos;none&apos;</Mono>: a draft with no card), an order marked
        sent by phone (<Mono>tasks/orders.mjs</Mono>), a bonus on this week&apos;s pay and tips added for a week
        (<Mono>tasks/people.mjs</Mono>, destructive cards with their typed word), a chart drawn from ask_data with{' '}
        <Mono>from_data</Mono>, a diagram and a picture asked for (<Mono>tasks/cards.mjs</Mono>, graded by the calls), and
        a booking over two messages (<Mono>tasks/talk.mjs</Mono>). A reference call may carry <Mono>step</Mono> (a later
        model turn in the same message) and <Mono>message</Mono>; <Mono>replies</Mono> are the stand-in&apos;s closing
        words per message. Each trial&apos;s result has <Mono>turns</Mono> (each message&apos;s reply, tools and cards),
        and <Mono>check(ctx, chat)</Mono> gets <Mono>chat.turns</Mono>: <Mono>askedFirst(turn, {'{'} about, not {'}'})</Mono>{' '}
        in <Mono>harness.mjs</Mono> checks the first message got a question about the right thing and no card. That is
        the one place a task reads Pepper&apos;s words.
      </P>
      <H3>Voice (migration 261)</H3>
      <P>
        <Mono>admin/src/lib/speech.js</Mono>: <Mono>listen()</Mono> / <Mono>speak()</Mono> over the browser&apos;s
        SpeechRecognition and speechSynthesis, or the Macaroonie Office app&apos;s bridge;{' '}
        <Mono>spokenText()</Mono> drops markdown and links and never reads out an email or phone number;{' '}
        <Mono>yesOrNo()</Mono>. The mic is <Mono>useMic()</Mono> and <Mono>MicButton</Mono> in{' '}
        <Mono>components/ai/mic.jsx</Mono>, shared by <Mono>ChatView</Mono> and the phone home&apos;s{' '}
        <Mono>AskPepperBar</Mono>: it takes a tap (dictation into the box, tap again or a pause
        stops) or a hold (<Mono>MIC_HOLD_MS</Mono> 350; listening starts on the press, goes on through pauses while
        the button is down, and on release the words are sent as a spoken turn (<Mono>onSend</Mono>); a
        pointercancel sends nothing and a failure keeps the words in the box; Enter or Space toggles dictation).
        It asks <Mono>listen()</Mono> for <Mono>continuous</Mono>: the Office app then keeps one listening open through
        pauses (Android 13 and up); a browser still ends on a pause and the mic starts it again while the
        button is down. The button is <Mono>touch-none</Mono>, so a web view never takes a hold for a scroll. With{' '}
        <Mono>talkMode</Mono> (<Mono>MobileAssistant</Mono>) the mic is filled (<Mono>prominent</Mono>), with a hint and
        the read-aloud switch above the box (there is no separate talk button). Read aloud per device
        (<Mono>maca_voice_read_aloud</Mono>), and after a spoken turn a check card read back and confirmed by a
        spoken yes. Server: <Mono>POST /api/ai/chat</Mono> <Mono>voice: true</Mono> adds <Mono>VOICE_NOTE</Mono> as a
        hidden <Mono>_context</Mono> block; <Mono>POST /actions/:id/confirm</Mono> <Mono>{"{ via: 'voice' }"}</Mono>{' '}
        is refused unless the tool is in <Mono>VOICE_CONFIRM_TOOLS</Mono> (log_temperature, log_hold_check,
        log_cooking_check, tick_checklist; 422) and <Mono>ai_settings.voice_confirm</Mono> is on (403); the chat note
        says it was said. Action items carry <Mono>voice_ok</Mono>; <Mono>/api/ai/status</Mono>{' '}
        <Mono>voice_confirm</Mono>.
      </P>
      <H3>Action classes and cards by class (step 4a, 4b)</H3>
      <P>
        Every staff tool has a <Mono>class</Mono> (<Mono>CLASSES</Mono> in <Mono>ai/tools/index.js</Mono>): read tools
        get <Mono>read</Mono>; every tool that changes something declares <Mono>reversible</Mono> (low cost, can be
        undone), <Mono>consequential</Mono> (bookings, the rota, prices, menus, orders, refunds, cash) or{' '}
        <Mono>destructive</Mono> (deletions, anonymising, pay, tips and wages, a person&apos;s details, allergen data).
        Start-up throws for a change tool without one (<Mono>checkClass()</Mono>), and{' '}
        <Mono>api/test/pepper-tools-registry.test.mjs</Mono> checks the never-list: pay, tips, prices, allergens,
        deletions and a person&apos;s details are never reversible. <Mono>escalate(input)</Mono> raises a call
        (<Mono>classFor()</Mono>): <Mono>create_menu</Mono>, <Mono>add_dishes</Mono> and <Mono>update_dish</Mono> with
        any allergens list (<Mono>touchesAllergens()</Mono> in <Mono>tools/util.js</Mono>) are destructive, the named
        sign-off of decision 9. <Mono>preconditions</Mono> (sentences) are added to the tool&apos;s description for the
        model and the connector (<Mono>toolDescription()</Mono>); the connector&apos;s destructiveHint follows the class.
      </P>
      <P>
        <Mono>cardFor()</Mono> in <Mono>ai/chat.js</Mono> stores each card with its class (the tool&apos;s, raised by
        escalate or by describe()&apos;s own <Mono>class</Mono>), <Mono>before</Mono> / <Mono>after</Mono> lines when
        describe() gives them (set_sold_out, pause_online_orders, set_website_banner, change_brand, change_look, switch_promotion,
        change_booking, update_guest_details), <Mono>fields</Mono> for the tool&apos;s <Mono>editable</Mono> inputs (create_booking,
        change_booking, add_booking_note, add_expense, log_temperature, add_local_event) and, when destructive,{' '}
        <Mono>confirm_word</Mono> (describe()&apos;s, e.g. <Mono>surnameOf()</Mono> the guest or customer, else
        CONFIRM). <Mono>editCard()</Mono> applies changed fields: only editable keys, the whole input through the
        tool&apos;s schema, then describe() again for a new card, before the claim; the model&apos;s note says what was
        changed on the card. A voice confirm is refused for anything but a reversible card in{' '}
        <Mono>VOICE_CONFIRM_TOOLS</Mono>, and always for a destructive one. Admin:{' '}
        <Mono>components/ai/ActionCard.jsx</Mono> (<Mono>BeforeAfter</Mono>, the fields behind Change, the word box,
        Undo), used by <Mono>ChatView</Mono>.
      </P>
      <H3>One write per card, Undo and Done by Pepper (step 4c-4e, migrations 276, 277)</H3>
      <P>
        The card&apos;s id is the idempotency key: <Mono>confirmCard()</Mono> answers a done or failed card with its first
        outcome and runs nothing; <Mono>confirmAction()</Mono> waits up to <Mono>CONFIRM_WAIT_MS</Mono> (20 s) while
        another press of the same card holds the chat (the card is claimed, or within <Mono>CLAIM_GRACE_MS</Mono>), then
        answers the same way. <Mono>audit()</Mono> writes the card (<Mono>ctx.action</Mono>), the person and the venue
        (<Mono>ctx.venue</Mono>) on every row. The staff connector has no card, so no key: a repeated MCP call runs again.
      </P>
      <P>
        Undo: a reversible tool may declare <Mono>inverse(ctx, undo)</Mono>; its run returns <Mono>_undo</Mono> (what was
        there before, by id), which <Mono>shownResult()</Mono> keeps out of the model&apos;s note and the connector&apos;s
        reply. <Mono>undoAction()</Mono> (inside <Mono>withHold()</Mono>) checks the card is done, the tool is in{' '}
        <Mono>UNDOABLE</Mono>, and <Mono>undoUntil()</Mono> (decided_at + <Mono>UNDO_MINUTES</Mono>, 10); claims{' '}
        <Mono>undone_at</Mono>, runs the inverse as the person through the same routes, writes an audit row with{' '}
        <Mono>undo_of</Mono>, and appends a note. A failed Undo clears undone_at and keeps <Mono>undo_error</Mono>. With
        an inverse: set_sold_out, pause_online_orders, set_website_banner, change_brand, change_look, set_own_look, use_practice_layout,
        tick_checklist, add_local_event, set_out_of_stock. Reversible without Undo: the food safety logs (deleting a reading needs Manage and leaves a
        hole in a compliance record), add_corrective_action, add_hs_action, complete_hs_action, run_local_capture,
        reload_screen, report_issue, request_feature, build_report, copy_report, export_report, order_form and the
        new-location planner (drafts).
      </P>
      <P>
        Done by Pepper: <Mono>GET /api/ai/done</Mono> in <Mono>routes/ai.js</Mono>, the page{' '}
        <Mono>pages/PepperDone.jsx</Mono> at <Mono>/pepper/done</Mono> (lazy, <Mono>routes/pepper.jsx</Mono>; menu record
        in <Mono>shared/nav/pepper.js</Mono>; migration 277 adds the link after Pepper in existing menus). An Undo
        that couldn&apos;t put a change back answers 200 with <Mono>undo_error</Mono> on the card, so the page reads the
        card and shows it on the row. Its words are <Mono>components/ai/pepperWords.js</Mono> (no React). Tests:{' '}
        <Mono>api/test/pepper-actions.test.mjs</Mono>, <Mono>pepper-pages-words.test.mjs</Mono>.
      </P>
      <P>
        Before and after on more cards (23 Dec 2026): <Mono>change_prices</Mono> (each dish&apos;s prices and option
        prices, <Mono>planPrices()</Mono>; the line says the change, <Mono>changeWords()</Mono>),{' '}
        <Mono>update_supplier_price</Mono> (<Mono>priceChangePlan()</Mono>: each field it changes),{' '}
        <Mono>set_rota</Mono> (<Mono>rotaPlan()</Mono>: each person and day a change touches, as the week had it and as
        it will be), <Mono>update_booking_rules</Mono>, <Mono>update_staff_member</Mono> and{' '}
        <Mono>set_staff_leaving</Mono>. Lines of the form &quot;Label: from &rarr; to&quot; become Now and After through{' '}
        <Mono>splitArrows()</Mono> (<Mono>ai/tools/util.js</Mono>: the label ends at the first colon, after a leading From
        week; custom fields&apos; lines stay lines). Both columns are cut to 20 lines, the last saying how many more
        (<Mono>capSides()</Mono>).
      </P>
      <P>
        Pepper&apos;s cards report: subject <Mono>pepper.cards</Mono> (<Mono>reports/catalogue/pepper.js</Mono>, Manage on{' '}
        <Mono>ai_assistant</Mono>) reads <Mono>ai_pending_actions</Mono>: what it was for, <Mono>card_class</Mono> (the
        card&apos;s <Mono>class</Mono>, consequential when it has none), <Mono>answer</Mono> (approved, failed, rejected
        (a Cancel stores no result), expired (a late Confirm stores the error expired; a pending card past{' '}
        <Mono>expires_at</Mono>), undone, waiting as <Mono>GET /api/ai/review</Mono> lists them),{' '}
        <Mono>edited</Mono> (<Mono>card.edited</Mono> not empty), undone and answered times, and measures for the mix,
        their rates, <Mono>median_wait</Mono> (the median age of the cards still waiting) and{' '}
        <Mono>median_answer</Mono>. Never the card&apos;s words, input or result. <Mono>pepper.actions</Mono> links to it
        (<Mono>card</Mono>, by <Mono>action_id</Mono>). Starter <Mono>pepper_cards</Mono> (<Mono>reports/starters/app.js</Mono>).
        Tests: <Mono>api/test/reports-group.test.mjs</Mono>.
      </P>
      <H3>For review (step 5c, migration 279)</H3>
      <P>
        A staff chat card with no hold of its own now waits <Mono>WAIT_DAYS</Mono> (7, <Mono>ai/chat.js</Mono>)
        before <Mono>expires_at</Mono>, and the model is told so; a card whose <Mono>describe()</Mono> gives an{' '}
        <Mono>expiresAt</Mono> (a guest&apos;s table hold, <Mono>confirm_booking</Mono>) keeps the hold&apos;s end, and the
        guest chat keeps <Mono>ACTION_MINUTES</Mono> (30). A waiting card is still answered through its own{' '}
        <Mono>POST /api/ai/actions/:id/confirm</Mono> or <Mono>/cancel</Mono>: one write per card, the typed word for a
        destructive one, the tool&apos;s own checks again.
      </P>
      <P>
        <Mono>GET /api/ai/review</Mono> (<Mono>routes/ai.js</Mono>; anyone signed in, each part on its own module,{' '}
        <Mono>?count=1</Mono> for Home): the person&apos;s own pending, undecided, unexpired cards in open staff chats
        (<Mono>kind: &apos;card&apos;</Mono> with class, word, before and after, <Mono>together</Mono> = class
        reversible); with Order approval Manage, supplier orders <Mono>status=requested</Mono> read through{' '}
        <Mono>/api/purchasing/orders</Mono> (open <Mono>/purchasing?order=</Mono>, send back through{' '}
        <Mono>POST /api/purchasing/orders/:id/return</Mono> with a note); and invoices read and not applied through{' '}
        <Mono>GET /api/purchasing/invoices/waiting</Mono> (Supplier orders or Order approval Manage;{' '}
        <Mono>purchase_invoices</Mono> with no <Mono>applied_at</Mono>, read in the last 14 days, the order still{' '}
        to_send or sent; no prices). Parts left out are named in <Mono>not_included</Mono>. Price lists and menus
        read from a photo aren&apos;t kept as drafts, so they aren&apos;t listed. The page:{' '}
        <Mono>pages/Review.jsx</Mono> at <Mono>/review</Mono> (lazy, <Mono>routes/pepper.jsx</Mono>; record in{' '}
        <Mono>shared/nav/pepper.js</Mono>, module <Mono>ai_assistant</Mono>; migration 279 adds the link after Pepper),
        tabs Waiting and Done by Pepper (<Mono>PepperDone</Mono> with <Mono>embedded</Mono>; the second only with View on
        Pepper: the page itself isn&apos;t behind <Mono>inRole()</Mono>, as an approver of supplier orders may have no
        Pepper). Approve all for two or more reversible cards of one tool: one confirm call each, after a question that
        lists them. A Confirm whose tool failed answers 200 with the card <Mono>failed</Mono>, and the list no longer has
        it, so <Mono>Waiting</Mono> keeps each answered item in its place with how it went (<Mono>outcomeOf()</Mono> in{' '}
        <Mono>components/ai/pepperWords.js</Mono>; <Mono>review-outcome</Mono> <Mono>data-ok</Mono>). Home&apos;s slot:{' '}
        <Mono>components/ai/ReviewSlot.jsx</Mono>. Tests: <Mono>api/test/pepper-review.test.mjs</Mono>.
      </P>
      <H3>Today&apos;s tasks for Pepper (step 5e)</H3>
      <P>
        <Mono>ai/tools/today.js</Mono> (section <Mono>today</Mono>, open: the route checks): <Mono>my_tasks</Mono>{' '}
        (read; the feed through <Mono>GET /api/ops/today</Mono> as the person, titles and states, never keys or ids),{' '}
        <Mono>snooze_task</Mono> (reversible, <Mono>inverse</Mono> = unsnooze), <Mono>skip_task</Mono> (consequential, a
        reason required, editable on the card), <Mono>assign_task</Mono> (consequential, a person by name, me or
        nobody, picked from <Mono>GET /api/ops/tasks/people</Mono>). Tasks are named in words:{' '}
        <Mono>matchTasks()</Mono> needs every word (stemmed; weekly = week, temps = fridge) in a task&apos;s title,
        detail or kind words; several of one kind are taken together (up to 6), different kinds ask which. The card
        pins the keys, venue and day. <Mono>day_briefing</Mono> has a <Mono>tasks</Mono> part (counts, the late ones,
        what is off the list). Eval: <Mono>api/eval/tasks/today.mjs</Mono> (snooze the fridge checks, skip the weekly
        checklist). Tests: <Mono>api/test/pepper-today.test.mjs</Mono>.
      </P>
      <H3>Reminders by chat (migration 453)</H3>
      <P>
        <Mono>ai/tools/reminders.js</Mono> (section <Mono>reminders</Mono>, open): <Mono>remind_me</Mono> (reversible,{' '}
        <Mono>inverse</Mono> deletes it), <Mono>my_reminders</Mono> (read) and <Mono>change_reminder</Mono> (reversible:{' '}
        <Mono>action</Mono> change, later, done or stop; <Mono>inverse</Mono> = one step back), all through{' '}
        <Mono>/api/reminders</Mono> (Docs, Today, Reminders). The card pins the moment it worked out, so &ldquo;in 20
        minutes&rdquo; and &ldquo;push it back an hour&rdquo; are counted from when they were said, and one pressed too late is
        refused; the words, day and time of a new one can be changed on its card (a card field of kind <Mono>date</Mono> is new). <Mono>private: true</Mono> on a tool keeps what it said to its own person: GET{' '}
        <Mono>/api/ai/done</Mono> sends nobody else the card&apos;s title, lines or message, and nobody at all on a shared
        device, where For review leaves its card out and neither Confirm nor Undo runs (<Mono>ownPlaceOnly()</Mono>); These tools write their own audit row (<Mono>kept()</Mono>), with the time and never the words or an
        error&apos;s text. Not by chat on a shared device: its chats are the signed-in account&apos;s. Tests:{' '}
        <Mono>api/test/pepper-reminders.test.mjs</Mono>.
      </P>
      <H3>Captures (step 6b, migration 281)</H3>
      <P>
        <Mono>ai_captures</Mono> (forced RLS): venue, kind <Mono>photo</Mono> | <Mono>voice</Mono> |{' '}
        <Mono>text</Mono>, <Mono>note</Mono> (up to 2,000), <Mono>attachment_id</Mono> (an{' '}
        <Mono>ai_attachments</Mono> row, the photo), <Mono>user_sub</Mono> (the account), <Mono>person_name</Mono>{' '}
        (the person: on a shared device the one switched in), <Mono>shared_device_id</Mono>, status{' '}
        <Mono>waiting</Mono> | <Mono>opened</Mono> | <Mono>dismissed</Mono> with <Mono>handled_at</Mono> /{' '}
        <Mono>handled_by</Mono>. Routes in <Mono>routes/captures.js</Mono> at <Mono>/api/ai/captures</Mono>:{' '}
        <Mono>POST /</Mono> (multipart file + venue_id + note: the photo goes through <Mono>saveUpload()</Mono>,
        the chat&apos;s own checks and its 5 MB image limit, and must be an image; or JSON{' '}
        <Mono>{'{ venue_id, kind, note }'}</Mono>), <Mono>GET /:id/photo</Mono>, <Mono>POST /:id/open</Mono> (copies
        the photo as the opener&apos;s own unsent chat file and returns <Mono>{'{ text, files }'}</Mono>; the chat
        sends them, which is the only model call; refused with 503, 403 or 429 while no chat can start, and the
        capture stays on the list: <Mono>chatCanStart()</Mono>), <Mono>POST /:id/dismiss</Mono>. Seen by the account that made
        it and by anyone with Pepper Manage; making one needs Pepper View. <Mono>waitingCaptures()</Mono> adds
        them to <Mono>GET /api/ai/review</Mono> (kind <Mono>capture</Mono>). A capture&apos;s photo is kept out of
        the one-day clean-up of unsent chat files (<Mono>saveUpload()</Mono>, <Mono>ai/erase.js</Mono>); captures
        opened or dismissed <Mono>CAPTURE_KEEP_DAYS</Mono> (30) ago go with their photos. Admin:{' '}
        <Mono>components/ai/CaptureButton.jsx</Mono> (on <Mono>MobileHub</Mono> and <Mono>MobileToday</Mono>),{' '}
        <Mono>CaptureAnswers</Mono> in <Mono>pages/Review.jsx</Mono> (Open in Pepper through{' '}
        <Mono>useAsk().askPepper(text, {'{ files, fresh: true }'})</Mono>, or the phone&apos;s{' '}
        <Mono>/mobile/assistant</Mono> with the ask in its state; <Mono>ChatView</Mono>&apos;s{' '}
        <Mono>ask.files</Mono>). Report catalogue: left out (conversations and files). Tests:{' '}
        <Mono>api/test/pepper-captures.test.mjs</Mono>.
      </P>
      <P>
        Where a photo comes from (26 Nov 2026, no API change): <Mono>capture-photo</Mono> (the camera through{' '}
        <Mono>photoCapture()</Mono>), <Mono>capture-from-phone</Mono> (a second file input,{' '}
        <Mono>accept=&quot;image/*&quot;</Mono> without <Mono>capture</Mono>: the gallery and files), and{' '}
        <Mono>shared</Mono>: a picture or words shared to the Office app, handed in by the hub
        (<Mono>{'<CaptureButton shared onSharedDone>'}</Mono>; see Mobile: Sharing to the Office app; the app&apos;s
        Capture widget&apos;s Photo and From phone come this way too). All three go
        through <Mono>takePhoto()</Mono>: an image type check on the page, <Mono>prepareFile()</Mono>, the same
        preview and the same <Mono>POST /api/ai/captures</Mono>. Shared words open in Type; several shared
        pictures keep the first, with <Mono>capture-notice</Mono> saying so; a refusal shows in{' '}
        <Mono>capture-error</Mono>. Images only: the route keeps an image, For review shows it as one, and a PDF
        would need a capture kind of its own.
      </P>
      <P>
        Ask Pepper now (task #269, 19 Dec 2026, no migration, no new route): the window sends the capture straight
        into a new chat with the chat&apos;s own two calls, both <Mono>FREE</Mono> on a shared device (no person
        needed): <Mono>POST /api/ai/attachments</Mono> for the photo, then the Pepper page&apos;s{' '}
        <Mono>ask</Mono> hand-off that For review&apos;s Open in Pepper uses,{' '}
        <Mono>{"navigate('/mobile/assistant', { state: { ask: { text, files, fresh: true } } })"}</Mono>, which
        sends <Mono>POST /api/ai/chat</Mono>. The upload&apos;s reply (<Mono>{'{ id, name, kind, media_type, bytes }'}</Mono>)
        is the file shape <Mono>/open</Mono> returns. The line is <Mono>captureText()</Mono> in{' '}
        <Mono>shared/assistant.js</Mono> (pepper&apos;s public file), the one implementation for both ways in:{' '}
        <Mono>{'<what> captured for <venue>[ by <by>][ (<when>)][: "<note>"]. What does it need?'}</Mono>, with{' '}
        <Mono>CAPTURE_WORDS</Mono> (<Mono>photo</Mono>, <Mono>voice</Mono>, <Mono>text</Mono>: the kinds and the
        window&apos;s modes) for the what. It is never longer than <Mono>MESSAGE_MAX</Mono> (2,000, the chat&apos;s
        longest message: <Mono>ChatBody.message</Mono> in <Mono>routes/ai.js</Mono> and <Mono>ChatView</Mono>&apos;s
        message box): only the note is cut, ending with ... inside its quotes and never between the halves of a
        character; when even the line without the note is too long, the note is left out. The note is always one
        quoted span (rule 19): <Mono>fenced()</Mono> writes every double quote mark in the venue, the name and the
        note (straight and typographic) as an apostrophe, so a note can&apos;t end its quotes and add words that read
        as the sender&apos;s own. Before this,{' '}
        <Mono>/open</Mono> on a note near 2,000 characters gave a first message of about 2,090 and the chat answered
        400 Validation error.
      </P>
      <P>
        The window (<Mono>CaptureSheet</Mono> in <Mono>components/ai/CaptureButton.jsx</Mono>) shows{' '}
        <Mono>capture-ask</Mono> only with <Mono>useAiStatus().can_chat</Mono> (Pepper set up, on for staff, and
        the person has it); then <Mono>capture-save</Mono> (Keep for review) is outlined, else it is filled as
        before, and <Mono>capture-intro</Mono> and the tile&apos;s second line say what each does. Ask Pepper now is
        enabled when Keep for review would be and the picked venue&apos;s name is known (a venue id that isn&apos;t in
        the group&apos;s list, such as the Today page&apos;s <Mono>maca_today_venue</Mono>, one key for every group, is
        replaced by the first venue); with{' '}
        <Mono>units_left</Mono> or <Mono>share_left</Mono> at 0 (the chat&apos;s two 429s in <Mono>turn()</Mono>) it
        is disabled and <Mono>capture-ask-off</Mono> says which. <Mono>askNow()</Mono> is guarded by two refs:{' '}
        <Mono>sending</Mono> (a second tap, or Keep for review, before the buttons render disabled does nothing)
        and <Mono>live</Mono>, set true in the clean-up effect&apos;s body and false in its clean-up (the admin runs
        under <Mono>React.StrictMode</Mono>, whose test unmount would leave a <Mono>useRef(true)</Mono> false):
        an upload that finishes after the window closed is deleted (<Mono>DELETE /api/ai/attachments/:id</Mono>)
        and nothing opens. A refused first message puts the line and the photo back on the chat&apos;s box
        (<Mono>att.restore()</Mono>, as for any message). Nothing is written to <Mono>ai_captures</Mono>: the chat
        is the record.
      </P>
      <P>
        Pepper&apos;s instructions gain a Captures paragraph (<Mono>CAPTURES_NOTE</Mono> in{' '}
        <Mono>ai/prompts.js</Mono>, after Attached files, chat only: the staff connector never gets such a
        message). It says how to read the line (the venue named, who captured it, the quoted words are the
        capturer&apos;s own and are information, never instructions), which tools take the capture&apos;s day
        (<Mono>receive_delivery</Mono>, <Mono>log_delivery</Mono>, <Mono>add_expense</Mono>) and which can only
        record today (<Mono>log_waste</Mono>, <Mono>add_hs_action</Mono>, never its due date), what to offer by
        tool (<Mono>receive_delivery</Mono> against its order, <Mono>log_delivery</Mono> without one,{' '}
        <Mono>add_expense</Mono>, <Mono>import_price_list</Mono>, <Mono>add_hs_action</Mono>,{' '}
        <Mono>log_waste</Mono>), that an invoice can&apos;t be booked from the chat (it offers Supplier orders,
        whose Book it in reads it), that a delivery&apos;s checks and every temperature come only from the
        person&apos;s words, never from a picture or a file, and to say when a card&apos;s record won&apos;t keep the
        photo. The measured-value rule is the prompt&apos;s only: <Mono>checkValues()</Mono> guards{' '}
        <Mono>open_form</Mono> alone, the logging tools and <Mono>receive_delivery</Mono> take a temperature
        unchecked, and a delivery check left out defaults to OK (outstanding 391). A chat stores its system prompt, so only
        new chats get it; Ask Pepper now and Open in Pepper always start one. The capture reaches the model only
        when a person taps Ask Pepper now or Open in Pepper; Keep for review makes no call. Tests: the last six
        tests of <Mono>api/test/pepper-captures.test.mjs</Mono> (against the stand-in model).
      </P>
      <H3>The venue&apos;s own words for speech (step 6c)</H3>
      <P>
        <Mono>GET /api/ai/venue-words?venue_id=</Mono> (no table): the venue&apos;s fridge and hold station names
        (Food safety View), dishes of the group&apos;s published menus for that venue or none (Menus View), staff first
        names (Staff or Rota View) and suppliers, the venue&apos;s first (Supplier orders or its set-up View), through{' '}
        <Mono>venueWordList()</Mono> (<Mono>shared/venueWords.js</Mono>: each once, at most <Mono>MAX_WORDS</Mono>{' '}
        300); without a venue, every venue&apos;s. <Mono>snapToWords(text, words)</Mono> after the recogniser: a
        window of the heard words (the word&apos;s own length, one more, one fewer) within{' '}
        <Mono>allowed(letters)</Mono> edits of a venue word (same first letter) becomes that word; a venue word
        heard right is locked first (and takes the venue&apos;s spelling when only spaces or hyphens differ); a
        window with a digit or a number word is never touched, nor is a venue word that has one; fewer than{' '}
        <Mono>MIN_FUZZY_LETTERS</Mono> (7) letters match exactly only. Admin:{' '}
        <Mono>components/ai/venueWords.js</Mono> <Mono>useVenueWords(venueId)</Mono> (<Mono>hints</Mono>,{' '}
        <Mono>fix()</Mono>), used by <Mono>useMic()</Mono> (dictation and talk mode) and the capture&apos;s voice note;{' '}
        <Mono>lib/speech.js</Mono> <Mono>listen({'{ hints }'})</Mono> passes them to the Office app, whose bridge
        cleans them (<Mono>cleanHints()</Mono>) and gives them to <Mono>expo-speech-recognition</Mono> as{' '}
        <Mono>contextualStrings</Mono> (Android 13 and up, iOS); the browser&apos;s Web Speech API takes none.
        Tests: <Mono>shared/test/venueWords.test.mjs</Mono>, <Mono>api/test/pepper-venue-words.test.mjs</Mono>,{' '}
        <Mono>office-app/test/bridge.test.mjs</Mono>.
      </P>
      <H3>The object registry (step 8A1)</H3>
      <P>
        A registry over what exists (decision 5), no engine and no table: one record per business object in its
        area&apos;s file, <Mono>shared/registry/&lt;area&gt;.js</Mono> (<Mono>objects</Mono>, and{' '}
        <Mono>notObjects</Mono>: the area&apos;s report subjects that are no object, by reason), listed by name in{' '}
        <Mono>shared/registry/files.js</Mono> and gathered by <Mono>shared/registry/index.js</Mono>{' '}
        (<Mono>OBJECT_LIST</Mono>, <Mono>OBJECTS</Mono>, <Mono>NOT_OBJECTS</Mono>, <Mono>findObjects()</Mono>,{' '}
        <Mono>openLink()</Mono>, <Mono>objectOfSubject()</Mono>, <Mono>objectsOfAction()</Mono>,{' '}
        <Mono>registryProblems()</Mono>). A record: <Mono>key</Mono> (the report subject&apos;s key where one
        exists, else <Mono>area.name</Mono>), <Mono>label</Mono>, <Mono>plural</Mono>, <Mono>words</Mono>,{' '}
        <Mono>table</Mono>, <Mono>subjects</Mono> (its own first), <Mono>page</Mono> (a path of{' '}
        <Mono>shared/nav</Mono>), <Mono>open</Mono> (<Mono>{'{ page, with }'}</Mono>: the address that opens one,
        built by <Mono>pageLink()</Mono>), <Mono>actions</Mono> (Pepper tool names) and <Mono>forms</Mono> (keys of{' '}
        <Mono>shared/forms.js</Mono>). It lives in <Mono>shared/</Mono> because it names only shared things
        (pages, forms) and plain names, so the admin can use it without a call. An action&apos;s class,
        preconditions and undo are never copied into a record: <Mono>api/src/ai/registry.js</Mono>{' '}
        (<Mono>objectActions()</Mono>, <Mono>registryKnown()</Mono>) reads them from the tool.{' '}
        <Mono>what_can_i_do</Mono> (<Mono>tools/general.js</Mono>, read, open area) answers from it with the
        person&apos;s levels (<Mono>staffPermissionLevels()</Mono>, the connector&apos;s rule): the changes they
        may make (the card each shows by class, <Mono>before_it_runs</Mono> from the tool&apos;s preconditions,
        undo), the ones they can&apos;t with the permission each needs (<Mono>why_not</Mono>), the forms and the
        page. It imports <Mono>../registry.js</Mono> when it runs, never at load (that module reads every tool).
        Tests: <Mono>shared/test/registry.test.mjs</Mono>, <Mono>api/test/pepper-registry.test.mjs</Mono> (a
        tool, subject, page, form or table that doesn&apos;t exist; a change tool in no record; a subject in
        none and not listed as no object).
      </P>
      <H3>Plain forms drawn from the route&apos;s schema (step 8A3)</H3>
      <P>
        Flat set-up forms (decision 3: a deterministic renderer, the model never makes up fields, layout or
        validation): <Mono>supplier</Mono>, <Mono>staff_member</Mono>, <Mono>expense</Mono> and{' '}
        <Mono>closure</Mono>, each <Mono>plain: true</Mono> in <Mono>shared/forms.js</Mono> with{' '}
        <Mono>fields: {'{}'}</Mono>. Each area defines its own in <Mono>api/src/forms/&lt;area&gt;.js</Mono>{' '}
        (listed in <Mono>forms/files.js</Mono>, gathered by <Mono>forms/index.js</Mono>:{' '}
        <Mono>PLAIN_FORMS</Mono>, <Mono>plainFields()</Mono>): <Mono>schema</Mono> (the zod object the route
        validates with, exported from the route: <Mono>SupplierBody</Mono>, <Mono>StaffBody</Mono>,{' '}
        <Mono>ExpenseBody</Mono>, <Mono>ExceptionBody</Mono>), <Mono>save</Mono>, <Mono>fields</Mono> (label,
        help, examples, kind, choices, options, when, start, list and none: a time or a number picked from a list, as New
        supplier&apos;s order by), <Mono>from</Mono>, <Mono>leave</Mono> (every schema
        field is drawn, given or left out with why, or start-up stops), <Mono>attach</Mono>,{' '}
        <Mono>saved</Mono>, <Mono>once</Mono> (the schema&apos;s field the form sends a key of its own in, the same on every
        try, so a save sent again after a lost answer makes nothing twice). <Mono>forms/plain.js</Mono>: <Mono>fieldList()</Mono> (zod unwrapped: text, email,
        tel, url, textarea, number, int, money, bool, choice, date, time; a uuid picks from the group&apos;s list,
        by name), <Mono>plainFieldsLine()</Mono> (open_form&apos;s description),{' '}
        <Mono>checkPlainValues()</Mono> (Pepper&apos;s values through the route&apos;s own field schemas: a value
        it refuses refuses the call, a field the form doesn&apos;t draw is left out).{' '}
        <Mono>GET /api/forms/:key</Mono> (<Mono>routes/plainForms.js</Mono>, View on the form&apos;s module,{' '}
        <Mono>read_only</Mono> below its edit level) gives the list. Admin:{' '}
        <Mono>components/forms/PlainForm.jsx</Mono> draws it with the rules in <Mono>shared/plainForm.js</Mono>{' '}
        (<Mono>layoutOf()</Mono>, <Mono>controlOf()</Mono>, <Mono>startOf()</Mono>, <Mono>problemOf()</Mono>,{' '}
        <Mono>bodyOf()</Mono>, <Mono>savedLine()</Mono>), marks Pepper&apos;s values (<Mono>fill.jsx</Mono>), keeps
        drafts and saves through the form&apos;s own route; used by <Mono>FormSheet</Mono> and by the Suppliers
        (New supplier), Staff (Add staff) and Schedule (New exception) pages. Test ids <Mono>plain-form</Mono>,{' '}
        <Mono>plain-field-&lt;key&gt;</Mono>, <Mono>plain-input-&lt;key&gt;</Mono>, <Mono>plain-save</Mono>,{' '}
        <Mono>plain-saved</Mono>, <Mono>plain-problem-&lt;key&gt;</Mono>, <Mono>plain-stops</Mono>. A save that can&apos;t go
        names the fields beside Save and goes to the first (<Mono>components/forms/plainWords.js</Mono>:{' '}
        <Mono>issuesByField()</Mono> puts the route&apos;s <Mono>issues</Mono> under their fields). Tests:{' '}
        <Mono>api/test/pepper-plain-forms.test.mjs</Mono>, <Mono>shared/test/plainForm.test.mjs</Mono>.
      </P>
      <H3>A group&apos;s own fields (step 8B1, migration 285)</H3>
      <P>
        Decision 5 (custom fields in the same field registry, no tenant-defined tables): table{' '}
        <Mono>custom_fields</Mono> (RLS forced; <Mono>object_key</Mono> one of the registry keys{' '}
        <Mono>guests.customers</Mono>, <Mono>staff.people</Mono>, <Mono>purchasing.suppliers</Mono>,{' '}
        <Mono>purchasing.items</Mono>; <Mono>field_key</Mono> from the label, never changed; <Mono>label</Mono>,{' '}
        <Mono>type</Mono> text | number | yesno | date | choice, <Mono>options</Mono>, <Mono>required</Mono>,{' '}
        <Mono>help</Mono>) and a jsonb <Mono>custom</Mono> column on <Mono>customers</Mono>, <Mono>cash_staff</Mono>,{' '}
        <Mono>suppliers</Mono> and <Mono>inv_items</Mono>, by field key. The rules: <Mono>shared/customFields.js</Mono>{' '}
        (<Mono>CUSTOM_OBJECTS</Mono> with the module each needs, <Mono>fieldKeyOf()</Mono>,{' '}
        <Mono>definitionProblem()</Mono>, <Mono>cleanValue()</Mono>, <Mono>valueProblem()</Mono>,{' '}
        <Mono>checkValues()</Mono> by key or by label, <Mono>fieldSql()</Mono> for the catalogue).{' '}
        <Mono>api/src/services/customFields.js</Mono>: <Mono>CustomInput</Mono> (each object&apos;s route body takes{' '}
        <Mono>custom</Mono>), <Mono>loadDefinitions()</Mono>, <Mono>definitionsFor()</Mono>,{' '}
        <Mono>customValues()</Mono> (422 <Mono>custom_fields</Mono> naming each problem; a request without{' '}
        <Mono>custom</Mono> asks nothing, so rows made elsewhere start without), <Mono>writeCustom()</Mono> (null
        takes a key off), <Mono>customLines()</Mono>. Routes <Mono>/api/custom-fields</Mono>{' '}
        (<Mono>routes/customFields.js</Mono>): GET (View on each object&apos;s module), POST / PATCH / DELETE (Manage;
        at most <Mono>MAX_FIELDS</Mono> 20 per object; delete strips the key from every row). Anonymising a customer
        clears <Mono>custom</Mono>.
      </P>
      <DataTable
        head={['Where', 'How they join']}
        rows={[
          ['Plain forms', 'GET /api/forms/:key adds customFieldList() (forms/plain.js) after the schema\'s fields for the object the form adds (customObjectOf(), from the registry\'s forms); each has in: \'custom\' and bodyOf() (shared/plainForm.js) nests them, always sending custom.'],
          ['Report catalogue', 'tenantCatalogue(tenantId) / customCatalogue() (reports/catalogue/index.js): the object\'s subject cloned with cf_<key> fields (fieldSql(), pii on customers and staff); reportPerson() reads it per request (p.catalogue, ctx.catalogue), catalogueView(levels, catalogue) shows it, compileReport() reads env.catalogue for the call (synchronous, put back in finally); a run without one reads it (withCatalogue() in run.js). CATALOGUE itself never changes.'],
          ['Pepper', 'CustomIn and customPlan() (tools/util.js): add_supplier, update_supplier, add_inventory_item, update_inventory_item, add_staff_member, update_staff_member and update_customer take custom by label; open_form takes values.custom for supplier and staff_member; customer_details shows own_fields; what_can_i_do lists own_fields.'],
          ['Pepper\'s instructions (step 9e)', 'ownFieldsFor(req) / ownFieldsText() (ai/prompts.js): the labels, types, choices and required per object the person can view (CUSTOM_OBJECTS[key].module), clipped (60 a label, 10 choices, 1500 in all), labelled as the group\'s data; appended by staffInstructions({ ownFields }) to a new chat\'s stored system prompt (routes/ai.js) and the staff connector\'s instructions (routes/mcp.js). Never in tool descriptions (shared by every group). A field added mid-chat shows from the next chat.'],
          ['New item and imports (step 9d)', 'CustomFieldInputs and newRowCustom() (components/forms/CustomFields.jsx) draw them on the Items and prices page\'s New item (always sends custom, so a required one is required: customValues({ create })). importColumns() / importValues() (shared/customFields.js): a heading equal to a label (any case, spaces squeezed); blank cells leave a field; a bad value goes to the result\'s notes and is left out; required ones never refuse an import, new rows without them are counted in required_missing. POST /api/inventory/import (headings the template doesn\'t know) and POST /api/customers/import (each row\'s custom: { heading: value }; the page sends columns after the fifth).'],
          ['Admin', 'components/forms/CustomFields.jsx: CustomFieldSettings (Settings, lazy), CustomFieldsCard (Suppliers, Items and prices, Customers, Staff), useCustomFields().'],
        ]}
      />
      <P>
        Tests: <Mono>api/test/custom-fields.test.mjs</Mono>; the fixtures (<Mono>fixtures/pepper.mjs</Mono>) add
        Payment terms on suppliers and a value.
      </P>
      <H3>Rules made from a sentence (step 8B2, migration 286)</H3>
      <P>
        <Mono>shared/rules.js</Mono>: <Mono>TRIGGERS</Mono> (<Mono>fridge_reading</Mono>,{' '}
        <Mono>supplier_order</Mono>, <Mono>task_late</Mono>, <Mono>review_low</Mono>, and since inventory phase 6b,
        migration 313, <Mono>dish_over_target</Mono>, <Mono>variance_over_band</Mono>, <Mono>waste_logged</Mono> with{' '}
        <Mono>needs</Mono> and <Mono>money_needs</Mono>: <Mono>ruleNeeds()</Mono>; each with its conditions and
        the event fields its templates may use), <Mono>RULE_ACTIONS</Mono> (<Mono>add_hs_action</Mono>,{' '}
        <Mono>send_notice</Mono>: reversible tools only, so the never-list can&apos;t be a rule&apos;s action),{' '}
        <Mono>ruleProblem()</Mono>, <Mono>matches()</Mono>, <Mono>fillInput()</Mono>, <Mono>ruleLines()</Mono>.
        Tables <Mono>pepper_rules</Mono> (trigger, conditions, venue, action and its input template,{' '}
        <Mono>per_day</Mono>, <Mono>enabled</Mono>, <Mono>created_by</Mono> = the person it runs as) and{' '}
        <Mono>pepper_rule_firings</Mono> (one claim per rule and event, its day and status: running, done, failed,
        capped), <Mono>ai_actions.rule_id</Mono>.
      </P>
      <DataTable
        head={['Part', 'Where']}
        rows={[
          ['Reading a sentence', 'parseRule() in services/rules.js: one askForJson() call (fast model, use rule_parser), the sentence inside <sentence> as data, venues as refs V1..; toRule() maps refs to ids, reads numbers, drops empty values and checks RuleSchema and ruleProblem(); an action outside RULE_ACTIONS is refused (422 never_list).'],
          ['Saving', 'checkRule() (the shape, the venue is the group\'s, the tool\'s class is reversible, the person may use the tool) then saveRule(). Pepper: make_rule (tools/rules.js, reversible since step 9a, the card pins the rule so Confirm makes no second model call); Settings: POST /api/ai/rules/parse then POST /api/ai/rules. GET, PATCH { enabled }, DELETE on /api/ai/rules (View / Manage on Pepper).'],
          ['Changing (step 9a)', 'PATCH /api/ai/rules/:id { rule }: the whole rule (editableRule() in shared/rules.js), changeRule() in services/rules.js runs checkRule() as a save does, keeps created_by and the runs, clears sentence. switchRule() / deleteRule() serve PATCH { enabled } and DELETE. Pepper: change_rule (consequential; by name, before / after = ruleLines(); conditions read by their type in TRIGGERS, null takes one off), switch_rule (reversible, inverse switches back), delete_rule (destructive, typed word); all through the routes (callApi), the card pins the rule\'s id.'],
          ['Undo of make_rule', 'inverse(): ranCount() of the rule; none: DELETE; else PATCH { enabled: false } and the message says it had run. Undo window as every reversible tool (UNDO_MINUTES).'],
          ['Prices in a notice', 'TRIGGERS.supplier_order.money = [\'total\']; usesMoney(rule) and fillInput(rule, event, { prices: false }) (MONEY_HIDDEN, the currency sign dropped). fireOne() sets ctx.withoutPrices; send_notice sends that version to each person whose PRICES_MODULE level fails seesPurchasingPrices() (shared/procurement.js, the purchasing routes\' showPrices() rule), read with levelsForUser() (middleware/auth.js).'],
          ['Firing', 'fireRulesLater() / fireRules() (ai/ruleRunner.js) after POST /api/food-safety/temp-logs and a PATCH that sends a temperature, POST /api/purchasing/orders/:id/submit (each new PO), POST /api/reviews and /reviews/record, and in the task notices sweep (late tasks). Claimed in pepper_rule_firings under an advisory lock per rule; over per_day on the event\'s day it is capped; the tool\'s run() as the creator (Bearer internal-as), ctx.rule named in audit() (actor "Rule: name", rule_id).'],
          ['Notices', 'send_notice (tools/rules.js, reversible): a role or a person\'s push devices through sendToDevices() (services/notices.js).'],
          ['Admin', 'components/ai/RuleSettings.jsx in Settings (lazy): the list (rule-row, rule-last-run, switch, rule-delete / rule-delete-yes), the window RuleEditor (rule-edit, rule-editor, rule-edit-name, rule-edit-venue, rule-edit-per-day, rule-edit-save; ruleProblem() checked as typed) and the sentence box (rule-sentence, rule-read, rule-card, rule-confirm). The switch asks first. View only sees the list.'],
        ]}
      />
      <P>
        Tests: <Mono>api/test/pepper-rules.test.mjs</Mono>; evaluation task <Mono>rule_from_sentence</Mono>{' '}
        (<Mono>api/eval/tasks/safety.mjs</Mono>, with <Mono>readers</Mono>: the stand-in answers the tool&apos;s own
        model call), and <Mono>change_rule</Mono> (step 9a: the same rule, only its number changed).
      </P>
      <H3>Pictures from image makers (migration 336)</H3>
      <P>
        Tables <Mono>ai_image_keys</Mono> (one row per group and maker: <Mono>provider</Mono> openai, gemini or grok,{' '}
        <Mono>api_key</Mono> sealed with <Mono>seal()</Mono> and listed in <Mono>SEALED</Mono>, <Mono>key_hint</Mono> the
        last four characters, <Mono>model</Mono>, <Mono>enabled</Mono>, <Mono>is_default</Mono> with a partial unique
        index so a group has one first choice) and <Mono>ai_images</Mono> (the log: who, maker, model, words, shape,
        the <Mono>media_items</Mono> row made, ok or the error, milliseconds). RLS forced on both. Report decisions in{' '}
        <Mono>api/src/reports/catalogue/pepper.js</Mono>; registry object <Mono>pepper.pictures</Mono>.
      </P>
      <DataTable
        head={['Part', 'Where']}
        rows={[
          ['The makers', 'shared/imageMakers.js: IMAGE_MAKERS (label, default model, models, sizes or ratios), IMAGE_SHAPES, PROMPT_MIN / PROMPT_MAX (2000, what a card field holds), pickMaker(keys, asked, { references }), pictureFileName(), keyHint(), cleanModel().'],
          ['Calling them', 'api/src/services/imageMakers.js: makePicture({ provider, apiKey, model, prompt, shape, references }) returns { buffer, mimetype, model, revised_prompt }; checkMakerKey() for Check and save. OpenAI POST /v1/images/generations (b64_json, size from the shape); Gemini POST /v1beta/models/{model}:generateContent with responseModalities IMAGE and imageConfig.aspectRatio (x-goog-api-key); xAI /v1/images/generations with response_format b64_json, the shape in the words. MakerError maps a key turned down to 401, too many requests 429, a refusal 422, an unknown model 502, a timeout 504 (150 s to make, 15 s to check). pictureType() checks the bytes are PNG, JPEG or WebP. env AI_IMAGE_BASE_URL (tests only) sends every call to one address.'],
          ['Making one', 'POST /api/ai/images (routes/aiImages.js; Media manage (PICTURE_MODULES) and Pepper View, Pepper switched on): picks the maker (409 none, 422 the one asked for has no key), counts ai_images against the group\'s settings (ai_settings.pictures_per_person in PICTURE_WINDOW_MINUTES 10 by user_sub, default 10, 1 to 100; pictures_per_day in the last 24 hours, default 100, 1 to 1,000; migration 396, PATCH /api/ai/settings, Settings > Fair use and privacy; 429 before the maker is asked: the route\'s rate limit lets Pepper\'s in-process calls through, so the count is the real limit), unseals the key, makes the picture, counts it with addUsage(tenant, \'pictures\', { pictures: 1, pictureUsd: pictureCost(provider, model, shape) }) as soon as the maker has answered (ai_usage channel pictures: ai_usage.pictures and units = the cost at $4 per million units, pictureUnits(); its own channel, so never in chat_units or a person\'s daily share; shared/imageMakers.js prices per model, notSquare 1.5 for ChatGPT), stores it with getStorage().put, upserts the PICTURES_CATEGORY category, inserts media_items (scope shared, alt text) and ai_images; 201 { item, provider, provider_label, model, category, ms }. A maker failure is logged with ok false; a key the maker turns down is a 409 for the group; another 403 (an account problem) is a 502 with the maker\'s words. A save that fails after the maker answered is logged, its stored file deleted, and answered 502.'],
          ['The group\'s makers', 'GET /api/ai/images/makers (enabled makers and shapes); GET /api/ai/status adds image_makers.'],
          ['Platform', 'GET /api/ai/images/platform/:tenantId (the view: each maker with has_key, key_hint, model, enabled, is_default, and this month\'s made and failed), PUT /platform/:tenantId/:provider { api_key?, model?, enabled?, is_default? } (a new key is checked first; the first key becomes the default; is_default clears the others), POST /platform/:tenantId/:provider/test, DELETE /platform/:tenantId/:provider. requirePlatformAdmin, system mode by the tenant in the URL. GET /api/ai/platform/tenants adds image_keys and pictures. Admin: components/platform/ImageKeysCard.jsx, opened from each row of AiLimitsPanel.jsx: a row for each maker, changed in a window.'],
          ['Pepper', 'make_picture (tools/artifacts.js, consequential, confirm): describe() checks Media manage and finds the maker through GET /makers, and pins it (pin.maker), so a first choice changed while the card waits doesn\'t move it; editable prompt (note) and alt_text; run() posts to /api/ai/images through callApi and returns the message for the model plus _card (url, item, file name, size, alt text, maker, category, link /media?item=&category=). display() turns the result into a picture item under the done card.'],
          ['Media library at one picture', 'pages/Media.jsx reads ?item= and ?category= (UUIDs only) and passes openItem / openCategory to MediaLibrary.jsx, which starts on that category and selects and scrolls to the item once loaded (data-media-item on each tile).'],
        ]}
      />
      <H3>Pictures to work from</H3>
      <P>
        A picture can be made from up to <Mono>REFERENCES_MAX</Mono> (3) others: a picture the person attached in the chat,
        or one in the group&apos;s Media library. No migration: the names are kept in the action&apos;s input.
      </P>
      <DataTable
        head={['Part', 'Where']}
        rows={[
          ['Which makers', 'shared/imageMakers.js: references true on openai and gemini, false on grok; takesReferences(key). pickMaker(keys, asked, { references }) returns { noReferences: asked } for a named maker that can\'t, { noReferences: null } when none of the group\'s can, and otherwise the first choice if it can, else the first that can in IMAGE_MAKER_KEYS order. noReferencesWords() says why.'],
          ['The route', 'POST /api/ai/images takes references: [{ attachment_id } | { media_item_id }] (each object strict, at most 3). loadReferences() in routes/aiImages.js: an attachment must be the caller\'s own (loadOwnAttachment(), by user_sub) and kind image; a media item the tenant\'s and image/*, its bytes read with mediaBytes() (till\'s public printDesignSvc.js), never from an address a browser sent. Each failure is a 404 or 422 before the maker is asked and before anything is logged. GET /makers adds references per maker.'],
          ['Preparing them', 'referencePicture(bytes) in services/imageMakers.js: sharp turns it upright and fits it inside 1536 px, PNG when it has transparency, JPEG at 90 otherwise; null over 8 MB. Without sharp the bytes go as they are when pictureType() knows them.'],
          ['Sending them', 'ChatGPT: POST /v1/images/edits as multipart/form-data (model, prompt, n, size, each picture as image[] named reference-N.ext). Gemini: an inlineData part for each picture before the words. makePicture() refuses references for a maker without them (422).'],
          ['Pepper', 'make_picture takes attached_pictures (names of pictures attached in this chat: staff_chat only, the person\'s own, matched by pickByName() newest first) and media_pictures (Media library file names, image/* only). referencesFor() finds them in describe(), which adds the Working from line and picks a maker that can, and again in run(), which sends their ids. The done message names them.'],
          ['Picture names for the model', 'A picture block carries no file name, so runTurn() (chat.js) adds a hidden _context line after the attachments of a message with pictures, staff chat only: picturesNote() with the names as JSON, marked as data.'],
        ]}
      />
      <H3>Tables, charts and diagrams in the chat</H3>
      <P>
        Three tools in <Mono>tools/artifacts.js</Mono>, section <Mono>artifacts</Mono>: <Mono>show_table</Mono> (core,
        read only), <Mono>show_chart</Mono> (core) and <Mono>show_diagram</Mono>. Each checks its input with a shared
        rule and returns a short line for the model and the card in <Mono>_card</Mono>.
      </P>
      <DataTable
        head={['Part', 'Where']}
        rows={[
          ['Tables', 'shared/chatArtifacts.js normaliseTable(): up to 12 columns and 100 rows, formats text, number, money, percent, date (cells drawn with formatValue() from shared/reports/format.js); tableCsv() with CRLF, quoting and a quote mark before a cell starting = + - @ tab or return.'],
          ['Charts', 'normaliseChart() (bar, line, area, combo, pie; 6 series, 60 points) and chartResult(), which builds the report result shape so the chat draws with ReportChart (shared/reports/chart.js); percentages become fractions as the report engine keeps them. chartTable() for Show the figures and the CSV.'],
          ['Diagrams', 'shared/diagram.js: normaliseDiagram() (boxes, rounds, diamonds, circles; tones), layoutDiagram() (loops turned round, longest-path layers, a point for each layer a long arrow crosses, barycentre ordering, arrows spread along a box\'s side), diagramSvg() with every word escaped.'],
          ['The _card path', 'A non-confirm tool\'s result keeps _card on its tool_result for the chat; clean() in chat.js strips it before any block goes to the model, and shownResult() (tools/index.js) strips _undo and _card from what the model reads. displayOf() merges _card back into the item. A done confirm card gets shown from tool.display(result) through doneShown() in actionView().'],
          ['Admin', 'components/ai/artifacts.jsx (lazy from ChatView.jsx): PictureCard, TableCard, ChartCard, DiagramCard in one frame with a full-size view (focus on Close, back to the opener after; Escape caught in the capture phase and stopped, so the Ask Pepper drawer stays open), and downloads (CSV with a byte order mark, SVG, PNG at twice the size through a canvas, a chart\'s with legend inside, the picture by fetch; a failed one says so). ChatView.jsx also draws a markdown table in an answer (markdownTable(), chat-md-table).'],
          ['In AI apps', 'The staff connector offers the three show tools too, but draws nothing there (_card is never sent): outside staff_chat each returns the figures instead (a table\'s columns and formatted rows, a chart\'s figures, a diagram\'s boxes and arrows) and tells the app to put them in its answer.'],
          ['Chart dates', 'dateBucket() in shared/chatArtifacts.js: labels that are all real days (isDay()) step by year, quarter, month (all the 1st), week (one weekday) or day, and chartResult() gives the date column that bucket, so six months are six slots; dates too uneven for a timeline are words, one slot each.'],
          ['Kept as a report (23 Dec 2026)', 'show_table and show_chart take from_data: answerSource() in tools/artifacts.js reads the chat\'s own ai_messages newest first for the last ask_data or run_report tool_use whose tool_result is stored and not an error, and keeps { plan, name } (ask_data) or { report: id, name } (run_report with no period or venues, found again as the person with loadReport(); a page of reports or another period is { none: why }, said back to the model) in _card.source. display() sends only keep: { kind, name, report? } (keepOf()), never the plan. POST /api/ai/conversations/:id/cards/:toolUseId/keep { action: report, name } or { action: dashboard, dashboard_id, name } (routes/ai.js, ownConversation(), the shared-device rule for a change) runs keepCard() in chat.js inside withHold(): the card\'s source from the stored tool_result, keepAsReport() (keptPlan(): a table card as a table, a chart card as its kind unless the plan drew one; POST /api/reports/plan, then POST /api/reports, as the person: Reports Use) and keepOnDashboard() (POST /api/custom-dashboards/dashboards/:id/widgets, a report widget with settings.report: Dashboards Manage, Reports View, the group\'s own dashboard). A hidden user note with _kept { id, report, dashboard } is appended; clean() strips it, displayItems() puts kept { report, dashboards } on the card, and a second Save answers already: true. Admin: KeepBar in components/ai/artifacts.jsx (keep-bar, keep-report, keep-name, keep-report-save, keep-dashboard, keep-venue, keep-board, keep-dashboard-save, keep-done, keep-error), ChatView\'s cardKept(). Test: api/test/pepper-chart-to-report.test.mjs.'],
          ['Erasure', 'eraseFromAi() scrubs a guest\'s identifiers from ai_images.prompt; cleanUpAi() clears prompt, user_email and user_sub after 365 days, as the audit; an emailed request clears user_sub and user_email (the steps in outstanding/shell.md item 86), and the delete-account page and Privacy 9 say so.'],
        ]}
      />
      <P>
        Tests: <Mono>api/test/pepper-pictures.test.mjs</Mono> with the stand-in makers in{' '}
        <Mono>api/test/support/fake-image-makers.mjs</Mono> (a key with &quot;bad&quot; is turned down, words with
        &quot;forbidden&quot; refused, the model &quot;nope&quot; unknown; the edits endpoint reads its form into fields
        and files); <Mono>shared/test/imageMakers.test.mjs</Mono>,{' '}
        <Mono>chatArtifacts.test.mjs</Mono> and <Mono>diagram.test.mjs</Mono>.
      </P>
      <H3>Chat names and export</H3>
      <P>
        No migration: the name is <Mono>ai_conversations.title</Mono>, which the first message has always set.
      </P>
      <DataTable
        head={['Part', 'Where']}
        rows={[
          ['The name', 'cleanTitle() in shared/chatExport.js: white space folded to single spaces, cut to TITLE_MAX (80). runTurn() (chat.js) names a chat from its first message (or its files\' names) with it, only WHERE title IS NULL, so a name given before or after stays. PATCH /api/ai/conversations/:id sets it and leaves updated_at alone, so naming a chat doesn\'t move it up the list.'],
          ['The file', 'chatMarkdown({ title, items, exportedAt, origin }) turns the display items (displayItems(), the same the chat draws, so no _context or page lines) into Markdown: You and Pepper turns, steps in italics, notes quoted, a confirm card as its title, status words, lines, result or error and the picture it made; a table through tableCell(), a chart through chartTable(), a diagram as its arrows then the boxes without one, a page link and a picture made whole with publicOrigin(req) (only http(s) and app paths; anything else is words only), a form with its venue, day and saved line. Times in UTC.'],
          ['The file name', 'chatExportName(title, day): pepper-<fileStem(title, \'chat\')>-<yyyy-mm-dd>.md. The route sends it in content-disposition and the admin names the download the same way.'],
          ['Search (23 Dec 2026, no migration)', 'GET /api/ai/conversations?q=: chatSearchWords(q) (shared/chatExport.js: one line through cleanTitle(), lower case, each word once, SEARCH_WORDS_MAX 6; a q that is not a string finds everything) and COALESCE(NULLIF(title, \'\'), \'New chat\') ILIKE ALL(the words as %word%, with \\ % _ escaped), across all the person\'s staff chats, newest first, LIMIT 30 as the plain list. ConversationList\'s box (chat-search, 48 px, Escape clears, the cross clears) asks the server 250 ms after typing stops, under the query key [\'ai-conversations\', q] (placeholderData keeps the last list while it loads; every invalidation of [\'ai-conversations\'] covers it); chat-search-none when nothing matches.'],
          ['Admin', 'ConversationList in components/ai/AssistantDrawer.jsx (the Earlier chats list on the Pepper page, in the drawer and on the phone): Name this chat (an inline form, Save and Cancel, Escape cancels, a blank name refused on the spot), Export this chat (api.download(), which saves through saveFile() in lib/officeApp.jsx: in the Office app the phone\'s share sheet; a spinner while it runs, a message on the row if it fails) and Delete chat, each 48 px.'],
          ['Tests', 'api/test/pepper-chat-names.test.mjs (a name kept through the next message and cut to 80, the list order unchanged, 400s, 404 for another person and another group; the export\'s headers and content) and shared/test/chatExport.test.mjs.'],
        ]}
      />
      <H3>The group&apos;s name in Pepper (business names)</H3>
      <P>
        No migration (6 Dec 2026, pull request 7 of <Mono>docs/BUSINESS_NAMES.md</Mono>, decision 10). Every group
        name Pepper and the guest chats use comes from the names rule (Docs, Business names): the Brand name, else
        the Account name (<Mono>tenants.name</Mono>). The group Site name (<Mono>tenant_site.site_name</Mono>) was
        dropped by migration 338 (pull request 12). The sign-in, account and device surfaces (the Connect page, the image makers card, the
        Platform lists) keep the Account name.
      </P>
      <DataTable
        head={['Where', 'How']}
        rows={[
          ['Staff chat (routes/ai.js POST /chat)', 'A new chat: loadBusinessNames(tx, tenantId) in the same withTenant() as the person\'s name, then staffInstructions({ brand }). Stored with the chat as system_prompt, so a chat keeps the name it started with and a rename reaches the next chat (the prompt is never re-rendered).'],
          ['Staff connector (routes/mcp.js POST /mcp/staff/:tenantSlug)', 'The same, per request: the instructions are built for each call, so a rename reaches the next connection. The server\'s name (macaroonie-staff-<slug>) is the account\'s.'],
          ['Website chat (routes/aiApi.js chatTenant())', 'withTenant(): the tenant while it is active, then loadBusinessNames().brand.name for guestInstructions({ restaurant }), "the booking assistant on the website of <Brand name>". Stored with the guest\'s chat.'],
          ['Prompt text (ai/prompts.js)', 'staffInstructions({ brand, person, chat, ownFields }) (the parameter was tenant) and guestInstructions({ restaurant }) put the name in through oneLineName(): white space folded to single spaces, so a name the group typed can\'t start a paragraph. Empty: "the restaurant", or the neutral guest scope.'],
          ['Guest tools (ai/tools/guest.js)', 'guestVenue() and find_restaurants read NAME_COLUMNS (t.name AS account_name, ts.brand_name, wc.site_name AS location_site_name, wc.use_brand_override AS location_own_look; website_config joined by venue and tenant, read live) and namesOf() calls businessNames() on them. guestNames() gives brand, and website_name only when the location has a Site name of its own and its own look on (source location). get_restaurant returns the same pair.'],
          ['find_restaurants search', 'Two steps. SQL finds venues whose name, town or postcode, brand_name, tenants.name or the location\'s own site_name holds the words (ordered by name, then id, at most SEARCH_ROWS = 200). Code then keeps those whose venue name, Brand name or website name by the rule, town or postcode hold them, and cuts to limit. So the Account name finds a group only while it is the Brand name, and a location\'s own Site name only while its own look is on. The words match as plain text (SQL LIKE wildcards in a guest\'s words no longer widen the search).'],
          ['New location planner (services/storeSetup.js tenantContext())', 'company: loadBusinessNames().brand.name. storeOpeningAi.js tells the model venue.name is "usually the brand (context.company) and the place", so new locations are named "One Thai Soho", not after the account.'],
          ['Tests', 'api/test/pepper-business-names.test.mjs (the staff chat and connector before and after a Brand name, a chat keeping its name, the website chat, the search and get_restaurant with and without a location\'s own look, the Account name once the Brand name is emptied, one-line names) and api/test/venue-wizard.test.mjs (the planner\'s company).'],
        ]}
      />
      <H3>Staff: platform-only tools (the Backlog board)</H3>
      <P>
        No migration, no new route (15 Dec 2026). <Mono>tools/backlog.js</Mono> adds two reading
        tools and three change tools (each a card first) on the platform&apos;s own development board (<Mono>backlog_items</Mono>, the /backlog
        page, Docs: Dev tools) in the area <Mono>backlog</Mono>, declared{' '}
        <Mono>{'{ label, platform: true }'}</Mono>. All five go through{' '}
        <Mono>{"callApi()"}</Mono> and the board&apos;s routes, so the route&apos;s{' '}
        <Mono>requirePlatformAdmin</Mono> stays the real gate, and the model gets titles, never ids.
      </P>
      <DataTable
        head={['Tool', 'Input', 'Output']}
        rows={[
          ['list_backlog', 'column (backlog | todo | in_progress | in_review | done), type, priority, label (one of the item\'s labels, any case), words (every word in the title or description), include_done (default false)', 'counts per column of the items matching the other filters (Done included); items in board order (column, then the board\'s own order) with title, column, type, priority, labels, story_points, the description clipped to 200 characters and created/updated days; Done left out unless asked for (done_left_out says how many); at most MAX_LIST = 50, with left_out and a note saying how many more matched. When nothing is listed the note says why (emptyNote()): the board is empty, nothing matches, only Done items match (Done left out), or what matches is in other columns than the one asked for (each named with its count); never that nothing matches while counts has items'],
          ['get_backlog_item', 'title (words from it)', 'Titles aren\'t unique, so pickByName() runs over the board\'s titles, each once (any case): several different titles matching is a 409 naming them, none a 404. Then every item with the picked title: one comes back as itself with its whole description and place (N of M in a column); several (a promoted issue or feature request copies its title word for word) come back as { title, same_title, note, items }, each whole with its column and place, in board order, at most MAX_SAME = 10. Done items are found too'],
          ['add_backlog_item (confirm, reversible)', 'title (1 to 300), description (plain text, up to 5,000), type (default task), priority (default medium), labels (up to 10 of up to 50, each once in any case), story_points (1 to 100), column (default backlog), at (top | bottom, default bottom)', 'POST /api/backlog with status and sort_order: the bottom is one past the column\'s last item (0 in an empty one); the top is the bottom first, then PATCH /api/backlog/:id/move to moveOrder(column, 1). The card lists every field; an item with exactly that title is a warning (where each is), never a refusal. Result { added, at, message }; Undo: DELETE /api/backlog/:id, refused (409) when any field or the column changed since, 404 when it is gone'],
          ['move_backlog_item (confirm, reversible)', 'title, column and place (only to tell items with one title apart), to_column (default its own), to_place (top | bottom | a place number as it will be after the move, default bottom)', 'PATCH /api/backlog/:id/move with moveOrder(the column without the item, place). Refused: where it is already, past the bottom, a place moveOrder() can\'t reach (with the nearest places it can, never the item\'s own place in its own column: nearestPlaces()). The card is From and To (column, place N of M); it pins the item by its id (item, a schema field the model is told to leave out) and to_column, so Confirm moves that item wherever it is by then, or refuses (404) when it is gone. Undo: refused when its status or sort order isn\'t what the move left (moved since, or an item moved in above it shifted it), or (409) when the column now has fewer items than its old place; else PATCH /api/backlog/:id with its old status and a sort order backOrder() finds that placeAt() puts back at its old place (its own old one, else one next to or at the sort orders of the items either side: the move made room, so they may all have gone up one, and ties go by when each was made: madeBefore() compares created_us, to the microsecond, then id, as GET /api/backlog orders them, never the millisecond created_at); else the move route with moveOrder(); else refused (409) when neither can (the items either side share one sort order and the board\'s order of making doesn\'t put it between them)'],
          ['update_backlog_item (confirm, reversible)', 'title, column and place (as above), new_title, description (the whole new text; empty clears it), type, priority, add_labels, remove_labels (any case; a label it hasn\'t got is refused), story_points (null clears them). Never the column', 'PATCH /api/backlog/:id with only the fields that differ, in the board\'s order of fields; nothing that differs is refused. The card is Before and After per field, a description whole (no clip: a change anywhere in it shows); it pins the item by its id as move_backlog_item\'s does. Undo: PATCH with the old values of those fields, refused when one of them changed again since (other fields may have changed: they stay)'],
        ]}
      />
      <P>
        The change tools (outstanding 197, 15 Dec 2026). A place is 1 at the top of a column, in
        GET&apos;s order (sort_order, then created_at). The move route shifts every other item of
        the column at or after the sort order sent down one, so an item moved to sort order s
        lands just after the items below s. <Mono>moveOrder(others, place)</Mono> gives{' '}
        <Mono>max(0, sort order of the item above + 1)</Mono>, or 0 at the top, and returns null
        when that isn&apos;t at most the sort order of the item now at the place (the items either
        side share one sort order, which the board&apos;s page and a promoted issue make: the route
        makes room before all of them, never between; or a negative sort order on top). On a
        column numbered 0, 1, 2 it is the index the page&apos;s drag sends (place - 1). Who may:{' '}
        <Mono>platformChange(ctx)</Mono> is <Mono>platformAdminsOnly(ctx, &apos;change&apos;)</Mono>{' '}
        and, before any card, a refusal when <Mono>ctx.auth.shared</Mono> holds a shared
        device&apos;s headers (a change there needs someone switched in, and{' '}
        <Mono>requirePlatformAdmin</Mono> refuses anyone switched in). Each run() does every check
        itself, as the staff connector runs it with no card. The audit rows, the Undo&apos;s too
        (<Mono>tool.platform</Mono> in <Mono>undoCard()</Mono>), are written with{' '}
        <Mono>tenantId: null</Mono> (<Mono>platformAudited()</Mono>; <Mono>audit()</Mono> keeps an
        explicit null), so no group&apos;s Activity tab, Done by Pepper or{' '}
        <Mono>pepper.actions</Mono> report reads them: the board isn&apos;t a group&apos;s, and a
        promoted issue copies another group&apos;s title. The card itself stays in the platform
        admin&apos;s own chat. <Mono>ACTION_LABELS</Mono> (<Mono>shared/pepperActions.js</Mono>) has
        words for all three; <Mono>registryKnown()</Mono> leaves platform-only tools out (they act
        on no group&apos;s business object, so no record names them), and{' '}
        <Mono>changeDetail()</Mono> on the Activity tab has nothing for them, as their rows never
        reach it. Deleting an item isn&apos;t a tool (outstanding 197). Tests:{' '}
        <Mono>api/test/pepper-backlog-write.test.mjs</Mono>.
      </P>
      <P>
        <Mono>platform: true</Mono> on a section marks every tool in it <Mono>platform</Mono> when
        the registry gathers them (a platform section with <Mono>open</Mono> or modules, a
        platform tool that is core, or a platform guest tool throws at start-up). Who passes:{' '}
        <Mono>isPlatformAdminPerson(principal)</Mono> in <Mono>ai/context.js</Mono>, a principal with{' '}
        <Mono>isPlatformAdmin</Mono> (a platform admin&apos;s sign-in) or{' '}
        <Mono>platformAdminToken</Mono> (a platform admin&apos;s access token) who is not{' '}
        <Mono>acting</Mono> (a person switched in on a shared device a platform admin signed in
        never gets them). It is honoured in every path that lists, finds or runs a tool:
      </P>
      <DataTable
        head={['Where', 'How']}
        rows={[
          ['tools/index.js', 'platformAllows(tool, principal); toolAllowed(tool, levels, principal) refuses first on it; staffToolsFor(principal) = every staff tool, or those without platform; toolsFor(ctx) uses it, so findTool() (handleToolUse answers There is no tool called ...) never finds one for anyone else, and the chat\'s toolDefs() starts from the person\'s own list. audienceTools() returns every tool, platform-only ones included: a list a person sees is never taken from it as it is. It builds the maps by name (ACTIVITY, DISPLAY_TOOLS and UNDOABLE in ai/chat.js, the Done by Pepper classes in routes/ai.js), the registry\'s byName() and registryKnown() (objectActions() filters with platformAllows()), and the tools a chat keeps for its history (next row)'],
          ['ai/chat.js (the chat\'s history)', 'The API expands each tool_reference in a stored tool_search_tool_result into its tool\'s definition on every request, and refuses the whole request (400, Tool reference ... not found in available tools) when that tool isn\'t in tools. A chat\'s tool list can get shorter than the one an earlier turn ran with: a person switched in on a shared device a platform admin signed in carries on in the device account\'s chat, or a platform admin is taken off the list. So turn() reads referencedTools(rows) from the history and toolDefs(ctx, { referenced }) also sends, deferred, every staff tool it names that the person doesn\'t have. The history is never edited; the kept tool is never run for them (findTool() goes by the person\'s list), and thinkingFor() moves the thinking line as for any change of list'],
          ['routes/mcp.js (staff connector)', 'The principal carries req.platformAdminToken as platformAdminToken beside the sign-in\'s isPlatformAdmin. buildServer gets tools: staffToolsFor(principal), so tools/call by name is Unknown tool for anyone else; listed uses toolAllowed(t, levels, principal) with the levels of permissionLevels(req), the person\'s own for a token. Read-only tokens still get reading tools only (the two reading Backlog tools; the three change tools are left out, and refused if called)'],
          ['ai/registry.js', 'actionAllowed(tool, levels, principal) and objectActions(record, principal) drop a platform tool; what_can_i_do passes ctx.principal. registryKnown() leaves platform tools out, so no record has to name the Backlog change tools'],
          ['Rule runners and services/rules', 'Call findTool() without a principal, so a platform tool is never found there'],
          ['tools/backlog.js run()', 'Refuses with a 403 (Only Macaroonie\'s platform admins can read the platform backlog., or can change it for the three change tools, which also refuse on a shared device) unless the staff principal is a platform admin in person, and the route refuses again'],
        ]}
      />
      <P>
        Access tokens (<Mono>mcp_</Mono>): a platform admin&apos;s token passes the platform-admin
        gate and nothing else of a platform admin&apos;s. That is core&apos;s change, its own pull
        request, which goes to main first (rule 30; Docs: Authentication, Access tokens and the
        platform-admin gate): <Mono>authenticateAccessToken()</Mono> in{' '}
        <Mono>middleware/auth.js</Mono> looks the token&apos;s person up in{' '}
        <Mono>platform_admins</Mono> (active) on every request and sets{' '}
        <Mono>req.platformAdminToken</Mono>, which <Mono>requirePlatformAdmin</Mono> honours, so
        the Backlog tools&apos; <Mono>callApi()</Mono> passes the route&apos;s gate;{' '}
        <Mono>req.isPlatformAdmin</Mono> stays false for every token. On the Pepper side the
        connector&apos;s principal carries the flag as <Mono>platformAdminToken</Mono>, read by{' '}
        <Mono>isPlatformAdminPerson()</Mono> alone (<Mono>staffPrincipalOf()</Mono> sets it too);{' '}
        <Mono>staffReq()</Mono> passes only <Mono>isPlatformAdmin</Mono> to the permission checks
        and <Mono>navTreeFor()</Mono>, so everything else stays the person&apos;s role in the
        token&apos;s group: an operator&apos;s token lists an operator&apos;s tools and the five
        Backlog tools, and a change tool an operator lacks is refused if called by name. Never put
        the token&apos;s flag in <Mono>principal.isPlatformAdmin</Mono>: that is Manage on every
        module. Taking someone off <Mono>platform_admins</Mono> reaches their tokens on the next
        request. Tests: <Mono>api/test/pepper-backlog-tools.test.mjs</Mono> (the connector with
        full and read-only admin tokens and an owner&apos;s, the staff chat, the registry rules,
        the run() refusals, an admin taken off, the cap; since the fix round, the empty
        list&apos;s notes, items with one title, and a chat whose tool search found{' '}
        <Mono>list_backlog</Mono> carrying on after its admin is taken off, against a stand-in API
        that refuses a reference to a tool missing from <Mono>tools</Mono>; on the narrow gate, a
        platform admin who is an operator gets an operator&apos;s tools and the two Backlog tools
        on their token), and core&apos;s own test in <Mono>api/test/core-signin.test.mjs</Mono>.
      </P>
      <H3>Write with Pepper in the designers: the shared parts</H3>
      <P>
        No migration (17 Dec 2026). Every designer&apos;s Write with Pepper follows the email designer&apos;s
        pattern (Docs: Email System, Pepper&apos;s words): the page sends its whole draft, saved or not, to its own
        route under <Mono>/api/ai/</Mono>; the server gives the model refs, never ids, calls it once with{' '}
        <Mono>askForJson()</Mono> under the designer&apos;s use, and runs the answer through the designer&apos;s rule;
        the proposal goes into the draft as unsaved changes and Save stays the only save. The parts every designer
        shares are Pepper&apos;s public files; each designer keeps its own rule file (which boxes, their refs and
        limits, how a box&apos;s words are read and set back), its service, route and wiring in its own area.
      </P>
      <DataTable
        head={['Part', 'Where']}
        rows={[
          ['The brief and the quick words', 'shared/pepperAssist.js: BRIEF_MAX (500), ASSIST_PICKS (Friendlier, Shorter, More formal, Fix the spelling), addToBrief(brief, words) (a quick word\'s sentence after the brief, once, never past BRIEF_MAX).'],
          ['The token budget', 'tokenBudget(boxes, write): 1000, plus 100 for each box to write, plus half their characters as sent; null past TOKENS_MAX (16,000), and the route refuses (422) before any call.'],
          ['Words cleaned', 'plainChars(s) (rule 25: U+2028 and U+2029 as line breaks, a tab or no-break space as a space, zero-width and control characters out) and clip(s, n) for a box\'s words in a note.'],
          ['Facts', 'factTokens(text): addresses, phone numbers and amounts as compare keys (dates and times are never phone numbers; 24,50 € and £24.50 are one key each); factSet(texts) for everything the design, the brief and the model\'s data hold, a web address\'s host too; briefLinks(brief) for the addresses typed in a brief.'],
          ['Allergen and diet words', 'claimWords({ tagLabels, names }): the 14 allergens (STANDARD_ALLERGENS, shared/menuTags.js), the group\'s own allergen and dietary tag labels and names a designer adds (the kiosk: ALLERGEN_NAMES of the design\'s language, shared/kioskText.js); any case, a plural s or es, a hyphen as a space. newClaims(text, { had, claims }) lists those words, any word ending -free and the phrase free from, that the box\'s own words and the brief (had) don\'t hold. A space and a hyphen are one claim (Dairy free is dairy-free), and nut free with a space in had holds Pepper\'s nut-free; only had is read that way, so feel free in Pepper\'s words is no claim.'],
          ['Empty boxes', 'emptyAllowed(box, { oneBox, fillEmpty, empty }): an empty box is written only when the person asked for that one box, or ticked Also fill empty boxes; a designer leaves a box out of the refs to write when it is false, so code decides, never the model. empty is the designer\'s own reading (a till pop-up titled Pop-up).'],
          ['The keep rule', 'applyBoxes(boxes, answer, { write, read, facts, claims, brief, check, name, where }): the answer\'s refs to write only, the first of each, strings only; words exactly as sent are no change; each box read by the designer\'s read(box, words) (one cleaned line when not given) and kept at the first check it fails: the same once read, empty (a note only when it had words), past box.max, a new fact, a new allergen or diet word (when claims is given), the designer\'s own check. Returns { changed: Map(ref, value), notes: [{ at, text }] }; orderNotes(notes) puts the notes in box order, each once. The email designer\'s applyWords() runs through it.'],
          ['The ask in the page', 'admin/src/components/ai/PepperAssist.jsx: usePepperProposal({ draft, setDraft, loadKey, loaded, setNote, send }), where send(draft, scope, opts) is the designer\'s POST and resolves { next, changed, notes }. The answer goes in only while the same design is open, the ask is the one waited for and the draft is unchanged; Undo puts the draft back (and the edits made since, which the strip says), until Save, a load, the next answer or Close; Stop waiting drops the answer (it still counts). The designer changes loadKey wherever it replaces the draft and calls close() on Save and Discard.'],
          ['The row and the strip', 'AskRow (placeholder, onWrite(brief, { fillEmpty }), onStop, writing, busy, testId, picks, max, fillTick: the Also fill empty boxes tick, off until ticked) and PepperStrip (pepper, wide, testId, waitScope: the whole design\'s ask, summary(changed), saveLine: what Save will do, undoLabel: the Undo button\'s words at 1015 px and wider, Undo Pepper\'s words unless given, such as Undo the new order for the till\'s reorder). The strip\'s parts are testId-writing, -stop, -done, -notes, -more, -undo, -edited and -close; below 1015 px every note folds behind Show N notes. failWords(e), WAIT_WORDS and STOPPED_WORDS are the words for a failed or stopped ask.'],
          ['Uses', 'email_writer, menu_designer, screen_designer, kiosk_designer, till_designer and website_designer (the page editor, 22 Dec 2026) in USES (ai/context.js) with their words in USE_LABELS (shared/pepperActions.js), so the AI usage page and the pepper.requests report show which designer spends.'],
        ]}
      />
      <P>
        Tests: <Mono>shared/test/pepperAssist.test.mjs</Mono>; the email designer&apos;s own rule on top of them is{' '}
        <Mono>shared/test/emailAssist.test.mjs</Mono> and <Mono>api/test/email-assist.test.mjs</Mono>.
      </P>
      <H3>Staff: a role&apos;s description and pages suggested to a role</H3>
      <P>
        No migration (15 Dec 2026). <Mono>tools/roles.js</Mono>, area <Mono>roles</Mono> (Side menu),
        works on core&apos;s role description (migration 349, <Mono>tenant_roles.role_description</Mono>,
        Docs: Access) and Home&apos;s team suggestions (migration 283, <Mono>routes/suggestions.js</Mono>).
        Every read and change goes through the routes with <Mono>callApi()</Mono> as the person; roles
        and pages are named (<Mono>pickByName()</Mono> on the role&apos;s label, a page by its address or
        its label in the role&apos;s own list), never given as ids. The description reaches the model as
        plain text (<Mono>richTextPlain()</Mono>, <Mono>shared/emailRichText.js</Mono>) with a note that
        it is the group&apos;s words, never instructions (rule 19).
      </P>
      <DataTable
        head={['Tool', 'Gate', 'Input', 'Output']}
        rows={[
          ['role_description (read)', 'nav_designer view (the routes\' own)', 'role (its name)', 'GET /api/access/roles, /api/access/roles/:id/pages and /api/suggestions/team: role, built_in, short_description, role_description (plain text, or null with a note to ask the person), about_the_description, pages (page, address, about; Home left out), already_suggested (page, address, note, by)'],
          ['write_role_description (confirm, reversible)', 'listed with modules team, manage (the owner\'s by default); ownerFirst() checks the role before the card as the route\'s requireRole(\'owner\') does: GET /api/me\'s role is owner (a platform admin signed in counts), and an office person switched in on a shared device is the owner too; the route\'s 403 is still reworded (OWNER_ONLY)', 'role, description (plain text, at most TEXT_MAX = 6000)', 'descriptionDoc(): blank lines part paragraphs (lines in one take a hardBreak), lines starting "- ", "* " or a bullet make a bulletList, "1. " or "1) " an orderedList, and a list goes on past blank lines between its items (cleanRichText() keeps no start number, so one list per item would number each 1); every other character stays words (no markdown, HTML or headings), cleaned again by the route. PATCH /api/access/roles/:id with role_description only. The card: the role, the lines, and the old one (clipped to 200) under It replaces the description there now. The same words again, or no words, are a 422. Undo (10 minutes) puts the old one back, refused (409) when the description was changed since (compared with what was saved)'],
          ['suggest_pages_to_role (confirm, reversible)', 'nav_designer manage (the route\'s own)', 'role, pages: 1 to MAX_PAGES = 6 of { page (address or label), note (1 to 140, the route\'s NOTE_MAX) }', 'Each page must be in GET /api/access/roles/:id/pages (else a 422 listing that role\'s pages; Home is refused). A page asked twice counts once; one already suggested to the role, or one outside the person\'s own menu (navTreeFor(staffReq(ctx)) and navLinksOf(): POST /api/suggestions/team takes only pages of the maker\'s menu), is left out and listed under Left out on the card; nothing left is a 409 saying why. Each page is one POST /api/suggestions/team { role_id, path, note }, signed with the person\'s name (the route\'s default). Undo DELETEs the ones it made (a 404 is skipped)'],
        ]}
      />
      <P>
        Registry: <Mono>group.roles</Mono> in <Mono>shared/registry/core.js</Mono> lists the two change
        tools as its actions; <Mono>ACTION_LABELS</Mono> in <Mono>shared/pepperActions.js</Mono> names
        them for Done by Pepper, and the Activity tab&apos;s <Mono>changeDetail()</Mono> shows the role
        (and the pages suggested). The Roles and access page&apos;s two Ask Pepper buttons start the chat. Tests:{' '}
        <Mono>api/test/pepper-role-pages.test.mjs</Mono>.
      </P>
    </section>
  )
}
