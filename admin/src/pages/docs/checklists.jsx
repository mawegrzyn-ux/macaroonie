// src/pages/docs/checklists.jsx
// The Docs page's "Checklists" section. Docs.jsx gathers every file in this
// folder (except parts.jsx) and shows them by order, then id.
import { H2, H3, P, Mono, DataTable, InfoBox } from './parts.jsx'

export const id = 'checklists'
export const label = 'Checklists'
export const order = 160

// ── CHECKLISTS ──────────────────────────────────
export function Section() {
  return (
    <section id="checklists" data-doc="">
      <H2>Checklists</H2>
      <P>
        Operator-defined recurring checklists (migration 083) — unlike Food safety, there
        is no fixed set of built-in checks. Tenants build their own templates with any
        number of tasks and a daily/weekly/monthly due schedule.
      </P>
      <H3>Schema</H3>
      <DataTable
        head={['Table', 'Purpose']}
        rows={[
          ['checklist_templates', 'One row per checklist definition: name, department, frequency (daily/weekly/monthly), due_day_of_week / due_day_of_month, sort_order.'],
          ['checklist_template_items', 'Ordered tasks belonging to a template. sort_order for drag-reorder.'],
          ['checklist_instances', 'One row per template per calendar occurrence (a specific day/week/month) — created on first interaction, not pre-generated. Records completed_by / completed_at.'],
          ['checklist_instance_items', 'Tick state per instance per template item.'],
        ]}
      />
      <H3>API</H3>
      <P>
        Mounted at <Mono>/api/checklists</Mono>, gated by <Mono>requirePermission('checklists', …)</Mono>.
        <Mono> GET /due</Mono> returns every active template of a venue, each with the state of the day, week or month a
        date falls in (a weekly one is there all week), with <Mono>do_by</Mono> and <Mono>due</Mono> (below). <Mono>GET
        /instance</Mono> + <Mono>PUT /instance</Mono> load/save the tick state for one
        template on one date — the instance row is created lazily on first PUT. There is
        no complete action: <Mono>PUT /instance</Mono> sets status{' '}
        <Mono>completed</Mono> when every active template item is ticked (keeping the first{' '}
        <Mono>completed_by</Mono>/<Mono>completed_at</Mono> while it stays complete) and{' '}
        <Mono>in_progress</Mono> with both cleared otherwise. The save sets the tasks in <Mono>items</Mono> and
        leaves the rest as they are (<Mono>notes</Mono> too, when left out), after taking hold of the instance row, so two
        people ticking one list at the same moment both keep their ticks; a task no longer on the list is a 404. It
        still keeps a row for every active task, ticked or not, which the reports count. Tick all is the client sending
        every task not ticked yet. Template
        CRUD and item CRUD/reorder live under <Mono>/templates</Mono> and
        <Mono> /templates/:id/items</Mono>.
      </P>
      <H3>The day a weekly or monthly one is to be done by (migration 447)</H3>
      <P>
        <Mono>shared/checklistDue.js</Mono> is the one rule. <Mono>due_day_of_week</Mono> (0 Sunday to 6) and{' '}
        <Mono>due_day_of_month</Mono> (1 to 31, a shorter month takes its last day) name the day; null is the end of the week
        (Sunday) or of the month. <Mono>doByOf(template, date)</Mono> gives the day, <Mono>dueOn(template, date, done)</Mono>{' '}
        <Mono>{'{ do_by, due }'}</Mono> with due <Mono>done</Mono>, <Mono>early</Mono>, <Mono>soon</Mono> (the last 7 days of a
        month&apos;s, 2 of a week&apos;s: <Mono>ASKS_BEFORE</Mono>), <Mono>today</Mono> or <Mono>late</Mono>, both null for a daily
        one, and <Mono>countsOn(template, date)</Mono> says whether it is one of the day&apos;s checks: from its day to the end of
        its period. <Mono>periodStartFor()</Mono> is there too. Who uses it: <Mono>GET /due</Mono>,{' '}
        <Mono>computeHsStatus()</Mono> (each checklist row has <Mono>counts</Mono>, <Mono>do_by</Mono> and <Mono>due</Mono>; the
        Overview and the Checks by day report add up the ones that count), Today (<Mono>opsToday.js</Mono>: nothing while
        early, then later, now, late), Pepper&apos;s <Mono>hs_status</Mono> and <Mono>checklists_due</Mono>, and the pages.
        Migration 447 set the days the old form had filled in by itself (Monday, the 1st) to null.
      </P>
      <H3>Closed days: follow opening days (migration 124)</H3>
      <P>
        <Mono>tenants.hs_follow_opening_days</Mono> (boolean, default false) is one switch for
        all H&amp;S: when on, a venue's closed days expect no daily checklists and no fridge,
        hold or cooking checks. "Closed" comes only from{' '}
        <Mono>services/openDays.js</Mono> (the same resolver Cash-up and the Rota use:
        exception, then date override, then weekly template). <Mono>openDatesOrNull()</Mono>{' '}
        returns null for a venue with no weekly template (treated as open every day) and{' '}
        <Mono>hsClosedDates()</Mono> returns the closed subset of a date list, empty when the
        setting is off.
      </P>
      <DataTable
        head={['Where', 'Effect']}
        rows={[
          ['GET/PATCH /api/hs-settings', 'routes/hsSettings.js. GET ?venue_id=&date= returns { follow_opening_days, closed } (view on any of food_safety, checklists, hs_dashboard, dashboard); PATCH { follow_opening_days } is owner/admin.'],
          ['GET /api/checklists/due', 'Each row gains not_required: true for daily templates when the venue is closed that day. Weekly and monthly rows are never not_required.'],
          ['GET /api/dashboard-tiles/hs-status', 'computeHsStatus() drops daily checklists and fridge/hold/cooking from expected (and completed) on a closed venue-day; unresolved out-of-range readings still count. Venue-days and days gain closed; status is \'closed\' when nothing is expected or unresolved, future days included. Checklist breakdown rows carry not_required.'],
          ['Admin', 'components/hs/HsSettings.jsx: HsSettingsButton({ venueId, section, label }) opens the H&S settings window (General = this switch, "No checks on days a venue is closed", owner/admin; the set-up sections from HsSetup.jsx need food_safety manage) on the page\'s venue. Used by Food safety, Checklists and the H&S Dashboard header (config.HeaderExtra). ClosedDayNotice: those pages and the phone\'s dashboard. Checklists puts not_required rows last on To do; Dashboard.jsx has a closed status style.'],
        ]}
      />
      <H3>Key files</H3>
      <DataTable
        head={['File', 'Purpose']}
        rows={[
          ['api/src/routes/checklists.js', 'All checklist routes.'],
          ['admin/src/pages/Checklists.jsx', 'Two tabs: To do (the day\'s checklists, each opened in a window to tick) and Set up (Manage: the checklists and their tasks, in a drawer; a pasted list adds many tasks at once).'],
          ['admin/src/components/checklists/checklistWords.js', 'The page in words, no React (api/test/hs-office-pages.test.mjs): runState() (Done, Late, 3 left, Not started, No tasks yet), dueSentence(), whenWords(), isLater(), and the choices of To be done by (DAY_CHOICES, dayPicked(), dayHint()).'],
          ['admin/src/components/hs/venueDay.jsx, dayRules.js', 'useVenueDay(venue): the venue\'s today held from when the person came to it, so a closing round goes on past midnight; NewDayNote is the line that offers the new day. Checklists and Food safety use it.'],
          ['admin/src/components/checklists/shared.jsx', 'ChecklistRunPanel — the tick-list UI, reused as-is by both Checklists.jsx and the H&S Dashboard\'s checklist widget, with a Tick all button. What is on screen is the list as the server has it with this person\'s own unsaved ticks on top (shownTicks()); saves go one at a time (a mutation scope), and one that fails puts the tick back and says which. Accepts a hideHeader + onStateChange mode ({ isCompleted, isPending, hasItems, tickAll, untickAll }) so the host renders ChecklistHeaderAction (Tick all, then an All done badge that offers a confirmed Untick all) in its own header.'],
        ]}
      />
      <InfoBox type="info">
        Completion used to be a separate step (a Complete button, then Reopen with a
        double confirm). Since October 2026 it follows the ticks only, so the dashboard
        widgets and the Checklists page can never disagree about it, and fixing a task is
        just unticking it.
      </InfoBox>
      <H3>Legacy spreadsheet import</H3>
      <P>
        <Mono>services/legacyImportSvc.js</Mono> (used by <Mono>routes/legacyImport.js</Mono>, the
        Import old records page, and <Mono>scripts/import-legacy-checklists.js</Mono>) reads the old
        CAFE_MANAGER workbook into checklist instances and food-safety logs. It never creates
        checklist templates: each checklist sheet is matched to an existing template of the same
        frequency whose task labels cover at least half of the sheet's columns. Preview and
        commit run the same code; only the transaction outcome differs. Reruns only fill gaps. The page
        (<Mono>pages/LegacyImport.jsx</Mono>, words in <Mono>components/foodSafety/oldRecordsWords.js</Mono>) checks
        first and adds after a question that names the venue; an answer counts only for the venue and the file it
        was asked with.
      </P>
      <DataTable
        head={['Sheet', 'Goes to']}
        rows={[
          ['KitchenDayChecklist, KitchenDayClosingChecklist', 'Daily templates, matched by exact task label'],
          ['KitchenWeekChecklist', 'Weekly template, matched by exact task label'],
          ['KitchenMonthChecklist', 'Monthly template, matched by exact task label'],
          ['Monthly Audit', 'Monthly H&S audit template. Questions matched by their number (1.1.0 ... 3.2.6) at the start of the task label, else by exact text; per-question Notes columns go to checklist_instance_items.notes; Completed By to completed_by'],
          ['FridgeFreezerChecksAM / PM', 'fs_temp_logs (creates equipment + AM/PM capture times if missing)'],
          ['HotFoodCheck', 'fs_cooking_checks'],
          ['DeliveryCheck', 'fs_delivery_checks'],
        ]}
      />
    </section>
  )
}
