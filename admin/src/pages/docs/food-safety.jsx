// src/pages/docs/food-safety.jsx
// The Docs page's "Food Safety Logs" section. Docs.jsx gathers every file in this
// folder (except parts.jsx) and shows them by order, then id.
import { H2, H3, P, Mono, DataTable } from './parts.jsx'

export const id = 'food-safety'
export const label = 'Food Safety Logs'
export const order = 150

// ── FOOD SAFETY ─────────────────────────────────
export function Section() {
  return (
    <section id="food-safety" data-doc="">
      <H2>Food Safety Logs</H2>
      <P>
        SFBB-style due-diligence logging, per venue and per day. Migration 076 (core
        tables), 077 (equipment capture times), 090 (hold stations + cooking sessions as
        their own reorderable/manageable entities rather than fixed enums), 142 (cooking
        items: where the cooking-check dish buttons come from).
      </P>
      <H3>Schema</H3>
      <DataTable
        head={['Table', 'Purpose']}
        rows={[
          ['fs_equipment', 'Fridges/freezers being monitored. sort_order for drag-reorder.'],
          ['fs_capture_times', 'Named check times for the fridges and freezers (e.g. Opening, Closing): one tile each on the page. None set up = one reading a day.'],
          ['fs_temp_logs', 'One row per equipment reading per capture time per day. Out-of-range readings carry a nullable corrective_action.'],
          ['fs_delivery_checks', 'One row per delivery logged: supplier, temp, condition, notes.'],
          ['fs_hold_stations', 'Named hot/cold hold stations (migration 090). sort_order for drag-reorder — replaces an earlier fixed set.'],
          ['fs_hold_capture_times', 'Named capture times for hold checks, same pattern as fs_capture_times.'],
          ['fs_hold_checks', 'One row per hold-station reading per capture time per day.'],
          ['fs_cooking_sessions', 'Named cooking-check sessions (migration 090) — e.g. "Lunch service" — with a required_items_count target and optional time_of_day. sort_order for drag-reorder; a new session goes to the end (max + 1).'],
          ['fs_cooking_settings', 'Migration 142. One row per venue: item_source menus | own | both (no row = menus). Edited in H&S settings, Cooking, Dishes to tap (GET/PUT /cooking-settings).'],
          ['fs_cooking_items', 'Migration 142. The venue\'s own cooking-check list: name, optional category (its tab; none = "Our items"), sort_order (drag), is_active (soft delete). /cooking-items CRUD + /cooking-items/reorder.'],
          ['fs_cooking_checks', 'One row per dish checked: menu_item_id (a menu dish) or cooking_item_id (an own-list item, migration 142), or neither for a typed one-off; dish_name always holds the name at the time. core_temp_c, corrective_action.'],
        ]}
      />
      <H3>API</H3>
      <P>
        Mounted at <Mono>/api/food-safety</Mono>, gated by <Mono>requirePermission('food_safety', …)</Mono>.
        Every collection follows the same shape: <Mono>GET</Mono> list for a venue/date,
        <Mono> POST</Mono> create, <Mono>PATCH</Mono> update by id, plus a
        <Mono> /reorder</Mono> endpoint for the four lists that are dragged into order
        (equipment, hold stations, cooking sessions, cooking items). <Mono>PATCH /cooking/:id</Mono>{' '}
        also takes <Mono>session_id</Mono> (checked against the reading's venue) so a
        reading can be moved to another session. See <Mono>src/routes/foodSafety.js</Mono> for the full
        route list — it mirrors the schema above one-for-one (equipment, capture-times,
        temp-logs, deliveries, hold-stations, hold-capture-times, holds, cooking-sessions,
        cooking, plus a <Mono>GET /defaults</Mono> for the built-in target/min/max per
        equipment type).
      </P>
      <P>
        A reading is filed under the day in its body: <Mono>log_date</Mono> (temp logs), <Mono>check_date</Mono> (holds,
        cooking), <Mono>delivery_date</Mono>. Left out, the route takes the server&apos;s UTC date, so every caller sends
        it. <Mono>is_within_range</Mono> is worked out by <Mono>withinRange()</Mono> on create, and again on a PATCH of a
        temp log or a hold that sends <Mono>temperature_c</Mono>, from the limits set up now; it turns each value into a
        number first, as Postgres numerics arrive as text. That PATCH also sets <Mono>recorded_by</Mono> and{' '}
        <Mono>recorded_at</Mono>, and a temp log&apos;s fires the <Mono>fridge_reading</Mono> rules as POST does. One with
        no temperature (a note on what was done) changes none of these
        (<Mono>api/test/food-safety-range.test.mjs</Mono>).
      </P>
      <P>
        The cooking picker's tabs and dish buttons come from{' '}
        <Mono>GET /cooking/items?venue_id=</Mono>, which returns{' '}
        <Mono>{'{ item_source, sections: [{ id, title, kind, items: [{ id, name, kind }] }] }'}</Mono>{' '}
        from <Mono>loadCookingPicker()</Mono> in <Mono>services/cookingItems.js</Mono>: menu
        sections of the venue's published menus (venue and tenant-wide), then own-list items
        grouped by category, per <Mono>fs_cooking_settings.item_source</Mono>. The H&amp;S
        test data generator calls the same loader. <Mono>POST /cooking</Mono> takes{' '}
        <Mono>menu_item_id</Mono>, <Mono>cooking_item_id</Mono> or a typed{' '}
        <Mono>dish_name</Mono>, and copies the name into <Mono>dish_name</Mono>.
      </P>
      <H3>Key files</H3>
      <DataTable
        head={['File', 'Purpose']}
        rows={[
          ['api/src/routes/foodSafety.js', 'All food-safety routes.'],
          ['admin/src/pages/FoodSafety.jsx', 'The page, recording only. The day is the venue\'s own, held past midnight (useVenueDay(), components/hs/venueDay.jsx). Tabs, with the keys a link names (?tab=): today (Fridges and freezers, and The rest of the day), deliveries, holds (Hot and cold holding), cooking. useSafetyDay() gathers the day\'s counts for the sentence under its name. An empty tab opens H&S settings on its section.'],
          ['admin/src/components/foodSafety/shared.jsx', 'What other pages import, handed on from the files beside it: the check panels, the review, useReadings(), TempKeypadModal. Used by the page, the H&S dashboards (office and phone), the form sheet and the receiving form. One implementation of each kind of check.'],
          ['admin/src/components/foodSafety/safetyWords.js', 'The rules in words, no React (api/test/hs-office-pages.test.mjs): readingState() (how a reading looks and the word under it), rangeWords(), taken(), dishesChecked(), deliveryFaults(), deliveryNeedsAction(), daySentence(), sessionForNow(), sameReading() (the record keeps one decimal), changesSince(), nextWaiting().'],
          ['admin/src/components/foodSafety/readings.jsx', 'TempChecksTable and HoldChecksTable: one drawing (ReadingTiles, a tile for each check time) over two kinds of record (KINDS). useReadings(kind, venueId, date) loads the places, check times and readings of a day.'],
          ['admin/src/components/foodSafety/deliveries.jsx', 'DeliveryChecksBoard (the form beside the week; give it the venue as its key) and DeliveryChecksPanel (the day\'s list with a window). DeliveryFields is the one form in both.'],
          ['admin/src/components/foodSafety/cooking.jsx', 'CookingChecksPanel and its window, CookingEntryModal. The session a new check goes into: the last picked, else sessionForNow().'],
          ['admin/src/components/foodSafety/review.jsx', 'useUnresolvedReadings() (the day\'s readings out of range with no action), and the two that work through it: EndOfDayReview (Put 2 readings right; it goes through the list as it was when opened, past any that somebody else has put right since) and CorrectiveActionsPanel (the form sheet).'],
          ['admin/src/components/foodSafety/parts.jsx', 'TempBox (a box to type in, or the keypad on a touch screen), TempKeypadModal, StateWord, useVenueZone(), useFoodSafetyReadOnly().'],
          ['admin/src/components/hs/HsSetup.jsx', 'A venue\'s set-up as sections of the H&S settings window (HsSettings.jsx): SETUP_SECTIONS is Fridges and freezers, Hot and cold holding, Cooking. setupSectionFor() takes a list\'s own key (capture_times, hold_capture_times, cooking_sessions, cooking_items) to its section. Fridge and holding check times stay two lists (/capture-times, /hold-capture-times). useList() is every list\'s add, change, remove and order; a change invalidates every fs-* query key, so an open check page follows.'],
        ]}
      />
      <H3>In range or not</H3>
      <P>
        <Mono>withinRange(temp, min, max)</Mono> (<Mono>services/readingRange.js</Mono>) is the
        one check for fridge, freezer and hold readings: the routes, the test data and the old
        workbook's import call it. It makes both sides numbers, because Postgres sends a numeric
        column as text. The answer is stored on the row (<Mono>is_within_range</Mono>) when the
        reading is logged. <Mono>PATCH /temp-logs/:id</Mono> and <Mono>PATCH /holds/:id</Mono>{' '}
        judge it again only when they send <Mono>temperature_c</Mono>; an action or a note leaves
        the mark as it was, also when the unit's limits have changed since. A cooking check is in
        range from 75°C. A temperature sent again also sets who took it and when, and a fridge&apos;s fires
        its rules as <Mono>POST</Mono> does.
      </P>
      <P>
        Until 23 Dec 2026 an action or a note judged the reading again by comparing text.
        Migration 406 put right the marks that could be shown to come from it, and set{' '}
        <Mono>mark_corrected_at</Mono> on those rows of <Mono>fs_temp_logs</Mono> and{' '}
        <Mono>fs_hold_checks</Mono>; logging the reading again, or changing
        its temperature, clears it.
      </P>
      <H3>How a reading saves</H3>
      <P>
        A box starts at <Mono>min_temp_c</Mono>, the low end of the safe range, when there is no reading, so the steppers
        have somewhere to start. That is for show: <Mono>readingState()</Mono> says Not logged until the server has a
        row, whatever the box holds. A step or typing saves 600 ms later (<Mono>scheduleSave()</Mono>), leaving the box
        saves at once, and a change still waiting when the cell goes (another tab, another day) is saved then rather
        than dropped. Leaving a box nobody changed saves nothing. The wheel leaves the box, or scrolling the page would
        turn its number.
      </P>
      <P>
        The first save makes the record (POST); a later one sends only the temperature to the reading that was on screen
        (PATCH by its id), or to the one just made when the list hasn&apos;t it yet. Saves of one reading go one at a time
        (<Mono>send()</Mono>). Each is kept by day, place and check time in <Mono>work</Mono>, and while it is there the box
        shows its figure. One that fails reads the day again first, as only the answer may be lost; if the reading
        isn&apos;t there its cell says so, with Try again, and leaving the page asks.
      </P>
      <P>
        On touch devices (<Mono>navigator.maxTouchPoints &gt; 0</Mono>) the box is a button that opens{' '}
        <Mono>TempKeypadModal</Mono>: some touch platforms (seen on a Linux/Chrome tablet) never show their own keyboard
        for a number box, which <Mono>inputMode</Mono> can&apos;t fix. The first key replaces the number it opened with.
      </P>
      <H3>The cooking window</H3>
      <P>
        <Mono>CookingEntryModal</Mono> starts at 75. The first save creates the check and every later one corrects it, one
        at a time and with only what changed (<Mono>changesSince()</Mono>): what changes while one is on its way goes when
        it comes back, also after the window has closed, and a save that fails by then is said on the page. Nothing is saved until somebody gives the temperature (<Mono>given</Mono>: typed,
        stepped, or Log it), so Close, Escape and Don&apos;t log it leave no record of an untouched 75. Pepper&apos;s reading
        (<Mono>target.proposed</Mono>) is saved by its OK, by a change or by Log it, never by Close. A check opened from
        Checked so far (<Mono>target.existingCheck</Mono>) can change its temperature, action and session, not its dish.
      </P>
      <P>
        <Mono>DELETE /api/food-safety/cooking/:id</Mono> hard-deletes the <Mono>fs_cooking_checks</Mono> row (this table
        has no <Mono>is_active</Mono> and nothing refers to its id). The window offers it only for a check already saved,
        to someone with Manage, and asks first.
      </P>
    </section>
  )
}
