// src/pages/docs/staff-rota.jsx
// The Docs page's "Staff & Rota" section. Docs.jsx gathers every file in this
// folder (except parts.jsx) and shows them by order, then id.
import { H2, H3, P, Mono, DataTable } from './parts.jsx'

export const id = 'staff-rota'
export const label = 'Staff & Rota'
export const order = 200

// ── STAFF & ROTA ──────────────────────────────
export function Section() {
  return (
    <section id="staff-rota" data-doc="">
      <H2>Staff &amp; Rota</H2>
      <P>
        Migration 106. Pages: <Mono>/staff</Mono> (<Mono>Staff.jsx</Mono>),{' '}
        <Mono>/staff/roles</Mono> (<Mono>StaffRoles.jsx</Mono>), <Mono>/rota</Mono>{' '}
        (<Mono>Rota.jsx</Mono>), <Mono>/rota/setup</Mono> (<Mono>RotaSetup.jsx</Mono>),{' '}
        <Mono>/rota-dashboard</Mono> (<Mono>RotaDashboard.jsx</Mono>). Shared UI in{' '}
        <Mono>components/staff/shared.jsx</Mono> (venue choice, sortable rows, modal, time
        select) and <Mono>components/staff/rota.jsx</Mono> (<Mono>RotaGrid</Mono>,{' '}
        <Mono>RotaDayList</Mono>, <Mono>RotaPayTable</Mono>, <Mono>RotaTipsTable</Mono>), used
        unchanged by both the Rota page and the dashboard widgets. API:{' '}
        <Mono>routes/rota.js</Mono> at <Mono>/api/rota</Mono>; maths in{' '}
        <Mono>services/rotaCalc.js</Mono> (<Mono>computeRotaWeek()</Mono>, pure, the one
        implementation used by GET pay and fill-wages); a venue&apos;s weeks are loaded by{' '}
        <Mono>services/rotaWeeks.js</Mono> (<Mono>computeWeek()</Mono>, <Mono>loadRotaWeeks()</Mono>,
        the reports area&apos;s file) with each week&apos;s own rules from{' '}
        <Mono>loadRuleBook()</Mono>; rules by week are written by{' '}
        <Mono>services/rotaRules.js</Mono> (migration 342, below).
      </P>
      <H3>Scope</H3>
      <P>
        Tenant-wide: roles, shifts, rota settings (one company, one set of rules; a new tenant
        starts empty). Per venue: staff (<Mono>cash_staff</Mono>, the same rows cash-up wages
        use), rota entries, weekly pay/points adjustments.
      </P>
      <H3>Leaving and off-rota periods (migration 164)</H3>
      <P>
        A person is off the rota on a day when it is after their <Mono>cash_staff.left_on</Mono>{' '}
        (last working day) or inside one of their <Mono>staff_rota_off</Mono> periods.{' '}
        <Mono>loadOffDays(tx, tenantId, venueId, dates)</Mono> in <Mono>routes/rota.js</Mono> is
        the one place that works this out, and every reader goes through it: GET week (blocked{' '}
        <Mono>off_days</Mono> per row, no row for someone off all seven days, the{' '}
        <Mono>away_staff</Mono> list), the entries PUT (422 on those days), copy (skips them) and{' '}
        <Mono>computeWeek()</Mono> (no pay row unless they have money that week). Only the days
        themselves change: weeks before a leaving date or outside a period are untouched, so old
        rotas, pay and tips still show the person. Setting a leaving date or adding a period deletes
        the person&apos;s entries on those days (a <Mono>dry_run</Mono> call counts them first, and
        the Staff page asks before going ahead); clearing the date or removing the period
        doesn&apos;t bring them back. People who left before a week are also left out of new wage
        weeks and the wages Add person list (<Mono>leftBeforeWeek()</Mono> in{' '}
        <Mono>CashRecon.jsx</Mono>), and from the day after their last day they drop out of the
        till&apos;s sign-in list (<Mono>loadTillStaff(..., {'{ signIn: true }'})</Mono> in{' '}
        <Mono>posSvc.js</Mono>, used by <Mono>tillConfig()</Mono>; the sequencer still knows them,
        so a late-synced sale from their last day is accepted). <Mono>is_active</Mono> is separate:
        off hides someone from every week. Admin: <Mono>LeavingSection</Mono> and{' '}
        <Mono>OffPeriodsSection</Mono> in <Mono>pages/Staff.jsx</Mono>, <Mono>AwayCell</Mono> and
        the Off the rota all week strip in <Mono>RotaGrid</Mono>, Left / Off rota cells in{' '}
        <Mono>buildRotaSheet()</Mono>.
      </P>
      <H3>Schema</H3>
      <DataTable
        head={['Table', 'Purpose']}
        rows={[
          ['staff_roles', 'Tenant job titles: name, points_multiplier numeric(5,2) default 1, sort_order, is_active. cash_staff.role_id references it ON DELETE SET NULL, but DELETE /roles/:id refuses (422) a role someone has or had in a past week (migration 342), so the SET NULL never runs on a role in use. points_multiplier holds this week\'s value; earlier weeks by rule role.points_multiplier.'],
          ['rota_settings', 'One row per tenant: mode (day_parts | hourly), slot_minutes (15 | 30 | 60), tip_round_to (numeric, null = to the penny) and tip_round_mode (nearest | up | down), migration 107; hide_closed_on_rota and hide_closed_on_print (booleans, default false), migration 110 (hide_totals_on_print, migration 114, dropped by 194). Missing row = day_parts / 30 / no rounding / show every day. tip_round_to and tip_round_mode hold this week\'s rounding (rules tip_round_to, tip_round_mode by week, migration 342); the other columns apply to every week.'],
          ['rota_shifts', 'Day parts: name, start_time, end_time (end <= start runs past midnight), points, sort_order, is_active. points, start_time, end_time and is_active hold this week\'s values (rules shift.* by week, migration 342). A shift used on a rota (ticked on any week, or on in a week with an hourly period: its shift.active timeline, else the live is_active) is switched off from a week (shift.active false) rather than deleted; any other is deleted, its own rule rows with it.'],
          ['staff_shift_rates', 'Per staff per shift rate (PK staff_id, shift_id): hourly rate for hourly staff, amount per shift for fixed/shift staff. Holds this week\'s rates (rule staff.shift_rate by week, migration 342; null = no own rate, the row deleted). The staff POST writes its list (replaceShiftRates()); the staff PATCH turns its shift_rates list into staff.shift_rate changes (shiftRateChanges()).'],
          ['rota_entries', 'venue_id, staff_id, work_date, and either shift_id (day-part tick) or start_time + end_time (hourly period); CHECK enforces one or the other. Partial unique index on (staff_id, work_date, shift_id). status (text, default on, CHECK on | sick | pto | uto | abs), migration 129: working or a kind of time off.'],
          ['tip_pots', 'Migration 108. Tenant-wide pots: name, distribution (house | points | manual), sort_order, is_active; surcharges (jsonb array of { name, pct 0-100 }, in the order applied, default []), migration 116; it replaced the single surcharge_name + surcharge_pct, which 116 copied into the array and dropped. PotBody takes surcharges (max 10); blank names are stored as null and 0% rows dropped (cleanSurcharges() in shared/tipPots.js, the one rule: rotaRules.js imports and re-exports it, and the admin\'s pot editor compares the form with the pot through it; potSwitchSteps(), the steps that switch a pot back from a week, which the API\'s refusal and the admin\'s hint both give), written with tx.json. cash_sc_sources.tip_pot_id (ON DELETE SET NULL) says which pot a cash-up source feeds this week (earlier weeks by rule source.pot, migration 342); it replaced cash_sc_sources.distribution (house/staff/split), which only ever fed the old single rota pot. Migration 143 adds payout_method (cash | bank) and payout_to (shares | people), both in PotBody. distribution, surcharges, payout_method, payout_to and is_active hold this week\'s values (rules pot.* by week, migration 342); the bin deletes a pot only from this week, and only one that has never held money and that no source fed before this week; any other, and any pot from an earlier week, is switched off from that week (Deletes, below; RR2 fix 3).'],
          ['tip_pot_lines', 'Named manual lines per pot (cascade). kind (amount | percent, migration 115). Values per venue week in rota_week_pot_lines (PK venue_id, week_start, line_id): £ for amount lines, % for percent lines; either may be negative (migration 115 dropped the amount >= 0 check). Lines are not rules by week: once any week has an amount on a line, PATCH /pot-lines/:id refuses a kind change (422) and DELETE sets is_active false instead (migration 342), so stored amounts always match the kind. GET /setup gives each line has_amounts.'],
          ['rota_rule_changes', 'Migration 342. One row per change of one rule field of one subject from a week: tenant_id, rule (CHECK: the 20 rule names, the same list as RULES in services/rotaRules.js, which rota-rules-unit compares), the subject columns shift_id, role_id, staff_id, pot_id, source_id (FKs ON DELETE CASCADE; CHECK rota_rule_changes_subject says which a rule needs: none for tip_round_*, staff_id and shift_id for staff.shift_rate, else one), from_week (date, a Monday or \'-infinity\' = the value before the first change), value (jsonb, checked by the rule\'s Zod schema: a number, an HH:MM:SS time, an enum word, a boolean, [{ name, pct }] for pot.surcharges, a uuid or null for staff.role_id and source.pot, which have no FK), changed_by (who made the change: whoDid(req), the person switched in on a shared device, else the account\'s email; null on the rows the migration seeded, which the admin shows with their date only), changed_at. (Migration 343 dropped took, the switch-off\'s record of its sources, with its CHECK: a pot\'s On or Off has no Remove.) Unique (tenant_id, rule, the five subject columns, from_week) NULLS NOT DISTINCT. RLS enabled and forced. In a group with hourly periods (entries without a shift) before the deploy\'s week, the migration records each shift switched off at deploy as on from -infinity and off from that Monday (Europe/London), so those periods keep counting it in past weeks; in any other group it writes nothing (a switched-off shift counted only for hourly periods), so off holds for every week as before.'],
          ['rota_week_pot_payees', 'Migration 143. Who a payout_to = people pot is paid to: one row per venue, week_start and pot (PK), staff_ids uuid[]. computeWeek() uses the latest row with week_start <= the week (DISTINCT ON pot_id ... ORDER BY week_start DESC), so a pick carries forward and older weeks keep theirs; an empty array means nobody. Set by PUT .../pots/:potId/payees { staff_ids } (rota_tips manage, staff must belong to the venue). Payees are added to the staff loaded for the week so a deactivated payee still shows.'],
          ['rota_week_pot_manual', 'Manual distribution: amount per venue, week, pot and staff. Replaced per pot by PUT .../pots/:potId/manual.'],
          ['rota_week_staff', 'Per venue, week, staff: pay_override; tip_unallocated (numeric(10,2) default 0, migration 119) is the person\'s net +/- nudge in £ (negative = given to the unallocated pot); points_nudge (numeric(8,2) default 0, migration 151) is their net +/- point tap; removed (boolean default false, migration 155) takes the person off that venue week\'s rota. (points_adjustment and tip_adjustment were dropped in migration 113.)'],
          ['cash_staff.left_on / left_note', 'Migration 164. left_on (date, null = still on the staff) is the person\'s last working day; left_note (text) the reason. From left_on + 1 they are off the rota: loadOffDays() marks those days { kind: \'left\' }, and a person off every day of a week has no row in it. Earlier weeks are untouched.'],
          ['staff_rota_off', 'Migration 164. Periods a person is off the rota: tenant_id, staff_id (cascade), from_date, to_date (both included, CHECK to >= from), note, created_by. RLS. Periods for one person never overlap (the POST refuses it); at most 731 days each. loadOffDays() marks the days { kind: \'off\', from, until, note }; a leaving date wins on a day both cover.'],
          ['rota_tip_moves / rota_tip_move_lines', 'Migration 113. One row per move: venue, week_start, kind (points | money), from_staff_id, note, created_by, created_at; lines: to_staff_id + amount (> 0, 2 decimals). ON DELETE CASCADE from the move. Migration 117 added action (move | add | remove; from_staff_id is set only for a move, CHECK-enforced): add gives each line its amount, remove takes it off, with no counterpart. computeRotaWeek() sums them into each person\'s points_adjustment / tip_adjustment, and totals.tips_added / tips_taken_out (money only).'],
        ]}
      />
      <H3>API</H3>
      <DataTable
        head={['Route', 'Module', 'Notes']}
        rows={[
          ['GET /setup', 'staff view', 'settings, shifts, roles and pots as set up this week (each pot line with has_amounts); changes: the group-wide rules\' changes by week, latest week first (by from_week, not by when they were made), [{ id, rule, shift_id, role_id, staff_id, pot_id, source_id, from_week, value, before, changed_by, changed_at }] (before = the value of the field\'s row before it; ruleChangeRows()); and this_week, the Monday (YYYY-MM-DD) a group rule change with no week starts from (thisWeekFor(): the time zone of the first active venue by name, else Europe/London). 403 without Staff view (it had no permission guard before migration 342). Never staff.* rows: a person\'s changes hold their pay and come with their venue\'s staff list.'],
          ['PATCH /settings; POST/PATCH/DELETE /shifts[/:id]; PUT /shifts/reorder; same for /roles', 'staff manage', 'Migration 342: the rule fields take from_week and dry_run (Rules by week) and the replies carry the impact. PATCH /settings: mode, slot_minutes and hide_closed_* apply to every week, tip_round_to and tip_round_mode go through setRules() (always called, so every reply has the impact; a dry run writes nothing at all); a real reply is the settings row plus the impact. POST /shifts { ..., from_week, dry_run }: a dated create writes shift.active (-infinity false) and (W true) unless nothing is on the rota before W; a dry run makes the row in a savepoint and rolls it back (id null). PATCH /shifts/:id: name every week; points, start_time, end_time, is_active by week; replies { id, ...impact }. DELETE /shifts/:id?from_week=&dry_run=: switch off or delete (Rules by week). POST /roles is undated. PATCH /roles/:id: name and is_active every week, points_multiplier by week. DELETE /roles/:id: 422 "Someone has this role, or had it in an earlier week, so it can\'t be deleted: untick Active to hide it" when cash_staff.role_id or any staff.role_id value names it.'],
          ['GET/POST/PATCH/DELETE /venues/:venueId/staff[/:id]; PUT .../staff/reorder', 'staff', 'GET returns left_on, left_note and off_periods [{ id, from_date, to_date, note }] (loadStaff withPeriods), changes: the person\'s staff.* rule changes by week (same shape as /setup\'s), and this_week on every row (the Monday in that venue\'s time zone; the reply stays an array, so it is on each person). POST (StaffBody, also the Add staff form\'s schema) is undated. PATCH (StaffPatch = StaffBody.partial() plus from_week and dry_run, migration 342): name, is_active and custom apply to every week (skipped on a dry run, custom still checked); role_id, pay_method and bank_amount are one change each; pay_type, pay_basis, default_rate and the own shift rates are one pay (RULE_GROUPS in rotaRules.js: the group \'pay\', owner staff_id, of staff.pay_type, staff.pay_basis, staff.default_rate and staff.shift_rate, as an own rate is read in the unit of the pay type). shift_rates is the whole list: shiftRateChanges() makes a staff.shift_rate change for every listed shift (the tenant\'s only) and a null one (no own rate) for each shift the person holds a rate for, or has changes of, that the list leaves out. setRules() fills in the pay fields and own rates the body leaves out with their value at the start (the earliest value for every week; filled: true in changes, skipped when it moves no week), so a change of any part of the pay from an earlier week also replaces every later change of any part of it (in replaces) and every week from the start pays in one unit; a field whose value the week already has and keeps writes nothing. The admin\'s Staff editor sends the whole pay as the form shows it (pay_type, pay_basis, default_rate and the whole shift_rates list) whenever any part of it changed. This week is in the venue\'s time zone; replies { id, ...impact }. DELETE deactivates anyone in cash_wage_entries, rota_entries, rota_week_staff, rota_tip_moves (giver), rota_tip_move_lines (receiver), rota_week_pot_manual, rota_week_pot_payees or rota_pay_adjustments, else deletes: a delete would take their part out of past weeks, other people\'s tips with it.'],
          ['PUT .../staff/:id/leaving { left_on: date | null, note?, dry_run? }', 'staff manage', 'Migration 164. dry_run returns { entries }: the person\'s rota_entries after left_on. Otherwise sets left_on / left_note, deletes those entries and returns { left_on, removed_entries }. null clears the date (deleted entries stay deleted). 404 for someone not in that venue.'],
          ['POST .../staff/:id/off-periods { from_date, to_date, note?, dry_run? }; DELETE .../off-periods/:periodId', 'staff manage', 'Migration 164. 400 when to is before from or the period is over 731 days; 422 when it overlaps one of the person\'s periods (names it). dry_run returns { entries } inside the dates; otherwise inserts, deletes those entries and returns the row + removed_entries. DELETE only removes the period.'],
          ['GET /venues/:venueId/weeks/:week', 'rota view', 'week_start, dates, open_dates, settings, shifts, staff (active plus anyone with entries, less people removed from the week who have none and people off the rota all week; each with sort_order, left_on and off_days { date: { kind: left, left_on, note } | { kind: off, from, until, note } }), entries, removed_staff (active people removed from this week with no entries: id, name, role_name, is_active, sort_order), away_staff (migration 164: active people off the rota every day of the week with no entries, other than those who left before it: id, name, sort_order plus the first day\'s off fields). :week may be any date; it snaps to Monday. open_dates is null when the venue has no venue_schedule_templates rows (nothing is hidden), otherwise the open dates from resolveOpenDaysForWeek().'],
          ['PUT .../weeks/:week/entries', 'rota manage', 'Whole-week replace (both modes). Each entry takes status (default on). The Clear rota button just saves an empty list. Optional removed_staff_ids (migration 155): the whole list of people off this week\'s rota; sent, it sets rota_week_staff.removed for them and clears it for everyone else in the venue week; absent, removals stay as they are. 400 for a date outside the week or a staff id not in the venue, 422 for overlapping periods for one person on one day, for entries belonging to someone in removed_staff_ids, or (migration 164) for an entry on a day the person is off the rota (after their leaving date, or in an off-rota period); the message names the person and the dates. Duplicate shift ticks are dropped. The grid drops entries on those days before saving, so an old draft still saves. Migration 342: a new tick of a shift not on the rota that week (rulesAt(monday).shifts, is_active false) is 422 naming the week (shiftOffText(): \'Lunch is off the rota from w/c 7 Dec 2026 (Rota setup)\' or \'... is on the rota from ...\'); a tick already stored for that person, day and shift is kept, and periods are never refused.'],
          ['POST .../weeks/:week/copy { from_week }', 'rota manage', 'Replaces the week with another week\'s worked (status on) entries, shifted by whole weeks. Time off is never copied, and nor are the shifts of people removed from this week or shifts landing on a day the person is off the rota (migration 164) (the response gives copied and skipped counts); 422 when the source week has nobody working, or only people removed from this week (nothing is replaced). Migration 342: ticks of a shift not on the rota in this week are skipped too (counted in skipped); 422 \'None of those shifts is on the rota this week (Rota setup)\' when nothing is left.'],
          ['GET .../weeks/:week', 'rota view', 'Migration 342: shifts are book.at(monday).shifts, every shift with its points, times and is_active as they were that week (the grid shows those on that week plus any the week uses), and each person\'s role_name is their role that week (book.person(staff, monday)); settings stay as set up now.'],
          ['GET .../weeks/:week/pay', 'rota_pay or rota_tips view', 'computeRotaWeek result: rows (incl. pot_shares / pot_shares_exact by pot id, tip_share total), pots (sources, lines, total, distributed, difference, kept_by_house), totals (hours, pay, points, tips_in, tips_shared, kept_by_house, tips_cash_in / tips_bank_in, tips_cash_left / tips_bank_left and their reasons (tips_left_over, tips_paid_over, tips_not_shared, tips_typed_over, tips_set_aside, tips_floored)), tip_rounding (that week\'s), no_pots (only when pots is empty and the caller can view tips: { pots, sc_total }, noPotsWeek() in routes/rota.js: how many tip pots the group has, 0 for none set up, and the venue\'s service charge and tips entered in Cash-up that week, which then feeds no pot; the Tips panel says every pot is off that week and how much goes to no pot; redactWeek() drops it without tips), rules_changed_from (migration 342: the latest week on or before this one from which a group-wide rule, or the role or pay of someone on the week, changed, or null: book.at(monday).changedFrom(staffIds); no figure, so not redacted). computeWeek() leaves out people removed from the week (rota_week_staff.removed), and people off the rota all week (migration 164: left before it or in an off-rota period), unless they have something that week: entries, a pay override, a pay adjustment, carried_owed, a manual pot amount, a tip move, a nudge or tap, or a people pot paid to them.'],
          ['GET /setup pots; GET /sc-sources; POST/PATCH/DELETE /pots[/:id]; PUT /pots/reorder; POST /pots/:id/lines; PATCH/DELETE /pot-lines/:id; PUT /pots/:id/lines/reorder', 'staff', 'Tip pot setup. POST and PATCH take source_ids (the whole list of Cash-up sources feeding the pot) with from_week and dry_run, in one transaction (migration 342). Only the sources the list moves change, as derived source.pot changes: a listed source not feeding this pot now feeds it from the week (moved from any other pot), and a source feeding it now that the list leaves out feeds no pot from then; a source left as it is makes no change, so its earlier weeks stay. PUT /pots/:id/sources is gone (migration 342). POST: a dated create writes pot.active (-infinity false), (W true) unless nothing is before W; a dry run is rolled back in a savepoint (id null). Its reply joins its two parts (the pot and its sources): changes and replaces of both, past_weeks merged by venue (mergePastWeeks()), this_week_changes true when either part\'s is, and wage_weeks [] (no pay rule). PATCH: name every week; distribution, surcharges (cleanSurcharges()), payout_method, payout_to, is_active by week. DELETE /pots/:id?from_week=&dry_run=: switch off or delete (a delete only from this week: no from_week, this week\'s Monday, or a group with nothing on the rota before this week; from an earlier week always a switch-off, used \'money\', \'source\' or \'none\'; the dry run says which, { action: \'delete\', changes, every_week } or the switch-off\'s impact), either way taking its sources out of it from the week (withoutPot(pot.id, { on: potsOn() }): never back into a pot that is off then; Rules by week; a source.pot change going back to a pot that is off from a later week carries none_from, that week); a switch-off that would take source money out of a week whose shares were typed by hand is 422 with the words the dry run gives in blocked (typedShareWeeks(), typed_weeks). A switch-off has no Remove: the pot is switched on again with PATCH is_active true and its source_ids from the same week (the bin from that week first when it is on this week). POST /pots/:id/lines { name, kind } is undated. PATCH /pot-lines/:id: a kind change is 422 once any week has an amount on the line; DELETE /pot-lines/:id with amounts sets is_active false (204), else deletes. GET /sc-sources: tip_pot_id is the pot each source feeds this week.'],
          ['PUT .../weeks/:week/pot-lines { amounts: [{ line_id, amount }] }; PUT .../weeks/:week/pots/:potId/manual { amounts: [{ staff_id, amount }] }', 'rota_tips manage', 'Weekly manual line values (null clears; may be negative; percent lines 400 outside -100..100) and manual shares (422 unless the pot is shared manually in that week: rulesAt(monday).pots, so a pot that was manual in October can still be corrected in October). Both return the recomputed pay payload.'],
          ['DELETE /rule-changes/:changeId[?dry_run=true]', 'staff manage', 'Migration 342. removeRuleChange(): undoes one change of a rule by week (a person\'s too, with the same permission). A rule in RULE_GROUPS takes every row of its group and owner from the same week with it (a person\'s pay type, paid per, rate and own shift rates changed that week: groupOf(), ownerOf()), so a week\'s pay is never left half there. The weeks it covered take the value before it; each timeline is normalised and the live column written from its last value. A source.pot row goes through offPotsOut() against every pot\'s On (potsOn()), so a source never goes back into a pot that is off. A pot.active row (a pot\'s On or Off) is refused: the dry run is 200 with blocked from potSwitchText() (\'Switching Bar tips off from w/c 30 Nov 2026 can\'t be removed. To undo it, open Bar tips in Tip pots, tick On and its sources, and save from w/c 30 Nov 2026.\'; the steps are potSwitchSteps() in shared/tipPots.js: the bin first when the pot is on this week (\'..., as it is on this week. Then open it again, tick On and its sources, and save from w/c ...\'); an On undone is the bin from its week, and with no later rows the words add \'If the panel offers Yes, delete instead, that deletes Bar tips, which undoes it too: it is offered only from this week, for a pot that has never held money and that no source fed before this week\' (the panel starts at this week, and an On of this week has no other way back); no step says to cancel and stop, as the bin from an earlier week always switches the pot off (RR2 fix 3: it used to delete a pot it judged never used from rows an earlier switch-off had already taken the sources out of, and the stop that words had to give left those sources out of the pot); for an On whose next row is an Off, the removal in Rule changes of that Off\'s "no pot" change of each source the bin sends back to another pot; and each later On or Off the save replaces, after the first, made again from its own week), with removed, changes and past_weeks empty and now its live On; the write is 422 with the same words (migration 343). Every field is planned first, and changeWeek() gives the first week each one moves; a field that moves no week is left as it is and out of the reply. A Remove that moves no week (a source\'s no-pot row while the pot it fed is still off, which offPotsOut() would write again) writes nothing: its dry run has blocked (stuckText() with noPotText(): \'Service charge (Ware) stays in no pot while Bar tips is off from w/c 7 Dec 2026. To put it back, switch Bar tips on again from w/c 7 Dec 2026 in Tip pots, then remove this change.\' when the pot has no later row; with the pot\'s one later row an On and no later change of the source, \'... Bar tips is on again from w/c 14 Dec 2026: to put it back from then, open Bar tips in Tip pots, tick Service charge (Ware) and save from w/c 14 Dec 2026.\'; else, with a dated Off, \'... undo that switch-off first (the line under it in Rule changes says how), then remove this change.\'; for a pot off in every week up to the row (made from a later week), without a week after "is off", every stretch the pot is on in up to the source\'s next change, each ticked from its On week and unticked from its Off week when that comes first (saves of the sources alone, which leave the pot\'s own On and Off rows as they are), the first tick preceded by an untick from the same week when the source is in the pot this week (the editor saves only what differs from this week), then the later changes of the source the first save replaces made again, but for a first one the saves leave in place (\'... Bar tips is on from w/c 16 Nov 2026 until w/c 23 Nov 2026 and from w/c 7 Dec 2026: to put it back in those weeks, open Bar tips in Tip pots, tick Service charge (Ware) and save from w/c 16 Nov 2026, then untick it and save from w/c 23 Nov 2026, then tick it again and save from w/c 7 Dec 2026.\'); with the pot off in every week up to the source\'s next change (that change\'s own week included), \'... Bar tips is off in every week from then up to the next change of Service charge (Ware), from w/c 30 Nov 2026, and that change sets which pot it feeds from then, so there is nothing to put it back into.\') with removed, changes and past_weeks empty, and the write is 422 with the same words. With dry_run=true it returns the reply before writing anything (no savepoint: every step before the writes only reads); the reply is the same either way: { id, rule, subj, from_week, value, now, every_week: false, this_week, removed: [{ id, rule, subj, from_week, value, before }], changes: [{ rule, subj, week, was, to, from, now, kept, none_from?, off_pot? }], blocked, replaces: [], past_weeks, wage_weeks, this_week_changes } (week: the first Monday from from_week whose value moves; was and to: its value in that week before and after, from = was; now: this week after; kept: what the weeks before from_week keep; none_from, on a source.pot change, the first week from then it feeds no pot and fed one before (noneFrom()); off_pot: the pot it would feed then, which is off; removed and changes in RULES order, then by subject; ruleImpact() over the fields that move). The admin\'s Remove asks it first and words its confirm from it (RuleChangeList, removeText()); a pot\'s On or Off shows potSwitchHint() in place of Remove. 404 for another tenant\'s id, 422 \'That is how it was before the first change\' for a -infinity row.'],
          ['PATCH .../staff/:staffId { pay_override }, POST .../tip-moves { kind, action (move | add | remove, default move), from_staff_id (move only), lines: [{ to_staff_id, amount }], note (required for add / remove) }, DELETE .../tip-moves/:id, POST .../reset-moves { kind: points | money | all }', 'rota_pay manage (pay override); rota_tips manage (moves, reset)', 'Each returns the recomputed pay payload (which includes moves: each with from_name, lines with names, total). A move whose lines add up to more than the giver has now (points, or tip_share for money) is 422, and so is a remove line bigger than that person\'s balance; moving to yourself or listing a person twice is 400. The UI (TipMoveModal in rota.jsx) turns equal / by amount / by % into final amounts with splitEvenly() / splitByPercent(), which work in hundredths so the lines add up exactly.'],
          ['POST .../tip-nudge { staff_id, direction: plus | minus }; POST .../reset-unallocated', 'rota_tips manage', 'Moves 0.50 (NUDGE_STEP in rota.js) between the person\'s tip total and the week\'s unallocated pot by adding -0.50 / +0.50 to rota_week_staff.tip_unallocated. Minus is 422 when the person\'s tip_share is under 0.50, plus is 422 when totals.tips_unallocated is under 0.50. A pg_advisory_xact_lock on the venue week serialises rapid taps so two can\'t pass the same balance check. reset-unallocated sets every nudge back to 0. computeRotaWeek() adds tip_unallocated into tip_share and reports totals.tips_unallocated = -sum of nudges; the UI is NudgeCells in rota.jsx (the -/+ buttons get a column each so the total lines up under its heading).'],
          ['POST .../points-nudge { staff_id, direction: plus | minus }; POST .../reset-points-nudges', 'rota_tips manage', 'Migration 151. Moves 0.5 (POINTS_STEP in rota.js) between the person\'s points and the week\'s spare points (rota_week_staff.points_nudge, net per person; spare points = -sum). Minus is 422 when the person\'s points are under 0.5, plus is 422 when totals.points_unallocated is under 0.5. Same advisory lock as tip-nudge. computeRotaWeek() adds points_nudge to the person\'s points (with point moves, floored at 0) and shares each points pot over everyone\'s points plus the spare points, so a minus tap changes nobody else\'s share; the spare points\' part is pot.unallocated (the remainder after people\'s exact shares, so it takes the odd penny), totals.tips_unallocated_points. A people pot pays its payees total - unallocated. reset-points-nudges sets every tap back to 0. UI: PointsCells in rota.jsx (+ disabled without a spare point); the Changed column shows points_adjustment + points_nudge.'],
          ['Carry-over', '—', 'What a week leaves unallocated carries into the next week: carriedInFor() in services/rotaWeeks.js = -sum(tip_unallocated) over every earlier week of the venue plus, for each earlier week with spare points left (sum(points_nudge) < 0), that week\'s totals.tips_unallocated_points (loadRotaWeeks(..., { carry: false, memo }), so no recursion, and each earlier week priced with its own rules; usually no such weeks). A rule changed from week W changes no week before W and not the carry into W; weeks from W, and the carry into later weeks, follow. computeRotaWeek({ carriedIn }) returns totals.tips_carried_in, tips_unallocated = carriedIn - sum(this week\'s tip_unallocated) (what + £ taps can hand out), points_unallocated, tips_unallocated_points and tips_carry_out = tips_unallocated + tips_unallocated_points. Changing an earlier week changes every later week\'s carry. Pay, fill-wages and the tip-move balance check call computeWeek with carry: false.'],
          ['POST .../pay-adjustments { staff_id, kind: extra | deduction | advance, amount > 0, note }; PATCH .../pay-adjustments/:id { amount?, note? }; DELETE .../pay-adjustments/:id', 'rota_pay manage', 'Migration 137. Each returns the recomputed pay payload. The staff member must belong to the venue. An advance also inserts an advance_repay row (same amount and note, source_id = the advance) in the following week; changing the advance\'s amount changes its repayment too if the repayment still equals the old amount; deleting the advance cascades to it. advance_repay can\'t be created directly but can be edited or deleted like any row.'],
          ['POST .../fill-wages', 'rota_pay manage', 'Upserts the cash_wage_reports header, updates rostered people\'s cash_wage_entries by staff_id (fully paid rows stay fully paid at the new total), inserts the rest, leaves other rows alone. Rostered includes anyone with pay adjustments or carried_owed. The total written is pay (after adjustments); hourly people get hours = paid_hours (worked + PTO) and rate = base_pay / paid_hours. Notes list the adjustments (new rows, or existing rows with empty notes). bank_amount = the row\'s bank_pay; a row whose cash due was fully paid stays fully paid at the new cash_pay. Tips are not written.'],
        ]}
      />
      <H3>Calculation (services/rotaCalc.js)</H3>
      <P>
        Times are minutes from the start of the work date; an end at or before the start adds
        24h. A day-part entry counts its whole shift. An hourly period counts its own minutes
        and, for each shift it overlaps, that shift in proportion (overlap / shift length);
        minutes outside every shift count as hours but earn no points. Each week is worked out
        with its own rules (migration 342): the shifts, settings, pots and role multipliers of{' '}
        <Mono>loadRuleBook().at(monday)</Mono> and each person's role and pay from{' '}
        <Mono>book.person(staff, monday)</Mono>, so a points, time or rate change from a week
        changes no week before it. A shift switched off that week is not overlapped by hourly
        periods (its minutes count as outside every shift); a day-part tick naming it still
        counts it.
      </P>
      <P>
        Entry status (migration 129): only <Mono>on</Mono> entries count as hours worked, days
        worked, shift fractions and points. <Mono>pto</Mono> is paid exactly like working it
        (hourly minutes, and it counts as a day for fixed / day and as having an entry for fixed /
        week). <Mono>sick</Mono>, <Mono>uto</Mono> and <Mono>abs</Mono> are unpaid. Each row
        reports hours (worked), paid_hours (on + pto), paid_days and absence_hours{' '}
        <Mono>{'{ sick, pto, uto, abs }'}</Mono>; totals add paid_hours.
      </P>
      <DataTable
        head={['Figure', 'Rule']}
        rows={[
          ['Hourly pay', 'Minutes in a shift at that shift\'s staff_shift_rates rate (else default_rate); minutes outside any shift at default_rate.'],
          ['Fixed / week', 'default_rate if the person has any on or pto entry that week.'],
          ['Fixed / day', 'default_rate x distinct days with an on or pto entry.'],
          ['Fixed / shift', 'Sum of (shift amount x fraction worked); shift amount = staff_shift_rates rate, else default_rate.'],
          ['Pay override', 'rota_week_staff.pay_override replaces the computed pay for that week (base_pay).'],
          ['Tip payout', 'Migration 143. computeRotaWeek() works out, per person, tip_cash and tip_bank (totals tips_cash = cash paid out, tips_bank, tips_handed_on) after tip_share. Pots paid to shares pay each person their pot share in the pot\'s payout_method. A people pot with payees for the week pays its whole amount to them (split equally in pence, splitPence()): its real total for a points pot, distributed for a manual one; each pot reports payout_method, payout_to, payees [{ staff_id, name, amount }], paid_to_people, no_payees (people pot with nobody picked, paid as shares) and payees_week. Then tip_balance = tip_share − what the pots paid the person is added to their cash (tip_settled_in = cash), or to bank when no shared pot is paid in cash; that also pays out tip moves and nudges. A negative tip_cash means the bank pots paid the person more than their tip_share (a pot paid to them, or a bank share they moved on, took out or tapped away), and they hand that much on; tip_bank is never below 0. The new row and total fields are in TIP_ROW_FIELDS / TIP_TOTAL_FIELDS. UI: PotPayout + PayeesModal on each pot card and Bank / Cash columns (hasPayoutSplit()) in RotaTipsTable; Paid in / Paid to in the pot editor (TipPotsSetup.jsx). RR2 (no migration): tips_cash_left = the non-house pots paid in cash (total) minus the sum of rows\' tip_cash, signed, so money handed on counts as paid back (tips_cash is positives only); tips_bank_left the same. In pence they equal left_over - paid_over + not_shared - typed_over + taken_out - added + set_aside + unallocated_points - floored (= ... + carry_out - carried_in - floored), held by api/test/rota-payout-unit.test.mjs on every case. A points pot paid to people pays its real total, so its rounding difference lands in the settling channel (tip_settled_in: the cash, or the bank when no shared pot is paid in cash). Money is handed on only in the cash and only when settled in cash: every pot pays a person 0 or more and the settling channel takes the balance. tipsLeftText(week, money) in shared/tipPots.js (public to other areas) words them; no reason claims a carry (carry_out is on the Tips in line), and the hand-on clause sits on the settling channel\'s phrase. TipsLeftNote (staff/rota.jsx) shows it, amber when tips_cash_left or tips_bank_left is below 0 in pence, a + handing out tips carried in included: which earlier weeks\' money really stayed in the cash or the bank isn\'t recorded. It sits in RotaTipsTable\'s pots part, so on the Rota page and on the rota_tips dashboard widget unless hide_pots (every dashboard, MobileDashboard included), and on the cash_tips_payout widget unless hide_notes; Pepper\'s rota_tips gives it as totals.left_after_paying_out. Service charge from a source feeding no pot that week is in no pot and isn\'t counted (outstanding 161). Reports: rota.weeks tips_cash_left / tips_bank_left.'],
          ['Pay adjustments', 'rota_pay_adjustments (migration 137): venue, staff, week_start, kind extra | deduction | advance | advance_repay, amount > 0, note, source_id (repay → its advance, ON DELETE CASCADE). computeRotaWeek({ payAdjustments, carriedOwed }) returns base_pay, adjustments[], extra_pay, deductions, advance, advance_repay, carried_owed, pay = max(0, base_pay + extra − deductions + advance − advance_repay + carried_owed) and pay_shortfall (the part below 0, not carried). carried_owed comes from last week\'s cash-up wage rows with cash_amount > 0 and cash_amount + bank_amount < total (sum of total − bank_amount − cash_amount per staff_id), loaded in computeWeek(). Pay method (migration 140): cash_staff.pay_method cash | bank | split + bank_amount (split: that much by bank each week, the rest cash); computeRotaWeek() splits pay with splitPay() in shared/payMethod.js into bank_pay / cash_pay (rows) and pay_bank / pay_cash (totals), all redacted without rota_pay. RotaPayTable shows Bank and Cash columns when showSplit (the Rota page: auto, when anyone has bank_pay; the Hours and pay widget: its show_bank option). All these fields are in PAY_ROW_FIELDS, so redactWeek() strips them without rota_pay. UI: the Adjustments column and PayAdjustModal in rota.jsx.'],
          ['Points', 'Sum of shift.points x fraction x role multiplier (1 with no role), plus points_adjustment (sum of point moves in minus out), plus points_nudge (the +/- half-point taps, migration 151), floored at 0.'],
          ['Pot total', 'gross = sum of the venue\'s week cash_sc_entries for the sources feeding the pot that week (source.pot by week; tip_pot_id is this week\'s), plus the pot\'s manual lines for the week: base = sources + £ lines (floored at 0), each percent line adds round2(base x pct / 100), so % lines never compound; gross = max(0, sources + every line\'s value). Each line in the summary carries value (its £ effect). surcharges apply in order, each amount = round2(remaining x pct / 100) where remaining starts at gross and drops by each amount, so they compound; surcharge = gross - remaining; total (what is shared, and what difference is measured against) = remaining. Pot summaries return gross, surcharges ([{ name, pct, amount }]), surcharge (their sum) and total; totals add tips_gross and surcharges (tips_in stays after surcharges). Pots on that week (pot.active by week) are listed, plus pots off that week still holding money that week.'],
          ['Points pot share', 'pot total x person points / total points (pot_shares_exact), rounded to a multiple of tip_round_to with tip_round_mode nearest | up | down as they were that week (migration 107; by week, migration 342; roundTip() works in whole pence).'],
          ['Manual pot share', 'rota_week_pot_manual amount for the person (staff with an amount are loaded even if inactive).'],
          ['House pot', 'No shares; its total is reported as kept_by_house.'],
          ['Per pot', 'distributed = sum of shares; difference = distributed - total (rounding over/under for points, still to share for manual). A person\'s tip_share is the sum across pots (tip_share_from_pots) plus tip_adjustment, floored at 0.'],
        ]}
      />
      <H3>Rules by week (migration 342)</H3>
      <P>
        Tip and pay rules apply from a week: a change made now from week W changes weeks from W
        on and leaves every week before W as it was worked out. <Mono>rota_rule_changes</Mono>{' '}
        holds each field's timeline (one row per rule, subject and from_week, the first row of a
        field from <Mono>-infinity</Mono> with how it was before its first change); the live
        columns hold this week's value. There are no changes for a later week: a later
        from_week is 422 'Pick this week or an earlier one' (planned changes are outstanding).
        The code is <Mono>api/src/services/rotaRules.js</Mono> (rota area; with{' '}
        <Mono>shared/tipPots.js</Mono> for <Mono>cleanSurcharges()</Mono> and{' '}
        <Mono>potSwitchSteps()</Mono>) for writing and{' '}
        <Mono>loadRuleBook()</Mono> in <Mono>services/rotaWeeks.js</Mono> (reports area) for
        reading.
      </P>
      <DataTable
        head={['Rule', 'Subject', 'Live column (this week)']}
        rows={[
          ['tip_round_to, tip_round_mode', 'the tenant', 'rota_settings'],
          ['shift.points, shift.start_time, shift.end_time, shift.active', 'shift_id', 'rota_shifts (points, start_time, end_time, is_active)'],
          ['role.points_multiplier', 'role_id', 'staff_roles'],
          ['staff.role_id, staff.pay_type, staff.pay_basis, staff.default_rate, staff.pay_method, staff.bank_amount', 'staff_id', 'cash_staff (role_id holds no foreign key in the timeline)'],
          ['staff.shift_rate', 'staff_id + shift_id', 'staff_shift_rates (null = no own rate: the row deleted)'],
          ['pot.distribution, pot.surcharges, pot.payout_method, pot.payout_to, pot.active', 'pot_id', 'tip_pots'],
          ['source.pot', 'source_id', 'cash_sc_sources.tip_pot_id (null = feeds no pot; no foreign key in the timeline)'],
        ]}
      />
      <P>
        <Mono>RULES</Mono> holds each rule's Zod value schema and how its live column is read
        (readTail) and written (writeTail); the migration's CHECK lists the same names, and
        rota-rules-unit compares the two. A new rule needs both.
      </P>
      <P>
        Writing: <Mono>setRules(tx, req, changes, {'{ fromWeek, dryRun, venueId }'})</Mono> is the
        only writer. changes are <Mono>{'[{ rule, subj, value, derived }]'}</Mono>: derived marks a
        change worked out from a list (a pot&apos;s source_ids, a person&apos;s shift_rates), not one the
        caller named, and the routes send only the items the list moves. A change can instead be{' '}
        <Mono>{'{ rule, subj, timeline }'}</Mono>: timeline(list, from) gives the field&apos;s whole
        timeline after it from the full one before it (its &apos;&apos; row first; the live column when
        the field has no rows) and the start (&apos;&apos; = every week), and the live column takes that
        timeline&apos;s value this week. <Mono>{'withoutPot(potId, { on })'}</Mono> is the one there is: a
        pot taken out of a source&apos;s source.pot timeline from the start (a row naming the pot from
        then on is dropped, so the value before it carries on; when the pot is still the value in
        force at the start, the source feeds no pot from then until its next row; every other row
        stays, so a later move to another pot is kept). With on, every pot&apos;s On by week
        (<Mono>potsOn()</Mono>: Map pot id to its pot.active timeline and live is_active), a value
        carried on that names a pot off in some week from the start feeds no pot from that week
        (<Mono>offPotsOut(list, from, offFrom)</Mono>, with <Mono>potOffFrom(on, potId, a, b)</Mono>
        the first week in [a, b) a pot is off; the pot being taken out counts as off from the start),
        so binning two pots gives the same result in either order and an off pot never collects a
        source&apos;s money. <Mono>removeRuleChange()</Mono> runs offPotsOut() on a source.pot timeline
        too, from the removed row&apos;s week. <Mono>RULE_GROUPS</Mono> lists the rules of one owner
        that change together, today one group, &apos;pay&apos;, owned by staff_id: a person&apos;s
        staff.pay_type, staff.pay_basis, staff.default_rate and staff.shift_rate (each own shift rate,
        one field per shift), as an own rate is read in the unit of the pay type
        (<Mono>groupOf(rule)</Mono> gives a rule&apos;s group, <Mono>ownerOf(group, subj)</Mono> the owner
        part of a subject). A change of one fills in the others it leaves out (each own rate the
        person holds or has changes of) with their value at the start (the earliest value for every
        week), marked filled: true in changes, so their later changes are replaced too and a rate
        dated back across a switch to fixed pay can&apos;t be paid as a weekly wage from that switch,
        nor an own rate of £11.00 an hour as £11.00 a shift; a filled change that moves no week is
        skipped like any other. It takes an advisory lock
        per tenant, finds the week with <Mono>fromWeekFor()</Mono> (below), skips a change the caller
        named, or a timeline, only when it changes no week (<Mono>sameTimeline()</Mono>: the field&apos;s timeline after
        it, normalised, is the one before it; so the value a field has now, saved from an earlier
        week than a later change of it, moves that change back, and one named for every week clears
        the field&apos;s rows), skips a derived change whose value is the field&apos;s value this week (for
        every week too, so a whole list saved for every week or from an earlier week never flattens
        the items it left alone), replaces the field&apos;s changes from that week on (they are listed
        in replaces), refuses a shift whose start and end would be the same in any week (400 &apos;A shift
        must have a length&apos;), writes the timeline (<Mono>normalise()</Mono>: a row equal to the one
        before it goes, and a lone -infinity row) and the live column. Rows are written with
        changed_by = <Mono>whoDid(req)</Mono> (<Mono>middleware/sharedDevice.js</Mono>: the person
        switched in on a shared device, else the account&apos;s email), and so are those of{' '}
        <Mono>removeRuleChange()</Mono> and the dated creates (<Mono>datedCreate()</Mono>). It returns
        the impact before anything is written:{' '}
        <Mono>{'{ from_week, every_week, this_week, changes: [{ rule, subj, from, to, kept, filled?, none_from? }], replaces, past_weeks, wage_weeks, this_week_changes }'}</Mono>.
        none_from, on a source.pot change whose to is a pot, is the later week it feeds no pot from,
        as that pot is off from then (<Mono>noneFrom()</Mono>, from the source&apos;s timeline before and
        after and the pots&apos; On by week).
        from and to are the values the start week has before and after it; for every week they are
        read at the week picked when one was (one before which the rota holds nothing, so
        fromWeekFor() made it every week), else at this week; a timeline change&apos;s are read at the
        first week from the start whose value it changes (a source moved into a pot after the week
        picked, taken out of it again, changes nothing at the week picked itself). kept is the value
        the weeks before the start keep (<Mono>valueBefore()</Mono>; null when the change is for
        every week). <Mono>ruleImpact()</Mono>{' '}
        gives past_weeks (the venue weeks before this week, from the start week on, already on the
        rota whose figures the change moves, by venue: from, to, weeks), this_week_changes (this
        week also holds rota data the change moves) and wage_weeks (the cash-up wage lists of
        some of those past weeks, which keep their figures until filled again). A venue week counts
        only when a planned change reaches it (reachOf(), below) and moves its value there
        (<Mono>movesWeek()</Mono>: the field&apos;s value that Monday before the change and after it
        differ), so a change from an earlier week to the value those weeks already had counts
        none of them. wage_weeks are always weeks of past_weeks that a change in{' '}
        <Mono>PAY_RULES</Mono> reaches and moves (for a person&apos;s change, weeks that hold their own
        rota data), never a week whose wages were typed into Cash-up with nothing on the rota,
        which fill-wages (422 &apos;Nobody is on the rota this week&apos;) can&apos;t redo. PAY_RULES are the
        rules that can move what fill-wages writes (staff.pay_type, pay_basis, default_rate,
        pay_method, bank_amount, shift_rate; shift.start_time, end_time, active); with none of them
        wage_weeks is []: tips never go into wages.
        With dryRun it writes nothing; the routes take <Mono>dry_run: true</Mono> in the body
        (DELETE in the query) and reply with that impact.{' '}
        <Mono>removeRuleChange()</Mono> undoes one row (DELETE /rule-changes/:changeId), with every
        row of its RULE_GROUPS group and owner from the same week (a week&apos;s pay as one). A pot&apos;s On or
        Off can&apos;t be removed (blocked from <Mono>potSwitchText()</Mono>, 422 on the write): it is
        switched back with the bin or the pot editor from the same week, as{' '}
        <Mono>potSwitchSteps()</Mono> (shared/tipPots.js) says, and a source&apos;s no-pot row while its
        pot is off is refused with <Mono>noPotText()</Mono>&apos;s words. A source&apos;s row goes back
        through offPotsOut() against every pot&apos;s On. It plans
        every field, gives each the first week it moves (<Mono>changeWeek()</Mono>), and leaves out
        a field that moves none; with nothing moving it is refused (blocked, 422 on the write). With
        dryRun (the route&apos;s ?dry_run=true) it returns before writing anything, with the removed
        rows (with before), the changes (week, was, to, now, kept, none_from, off_pot) and
        ruleImpact()&apos;s weeks, so the admin&apos;s Remove can say what it will do first.
      </P>
      <P>
        This week: <Mono>thisWeekFor(tx, tenantId, venueId)</Mono> is this week&apos;s Monday in the
        venue&apos;s time zone (else that of the first active venue by name, else Europe/London). GET /setup gives it as
        this_week for the group&apos;s rules and each staff row for its venue, and the admin compares a
        picked week with that, not with the browser&apos;s clock. <Mono>fromWeekFor()</Mono> takes no
        week as this week and &apos;start&apos; as every week, refuses a later week (422 &apos;Pick this week or
        an earlier one&apos;), and turns a week before which the rota holds nothing into every week
        (every_week true, from &apos;start&apos;, from_week the week picked).
      </P>
      <P>
        What the rota holds in a week is <Mono>weekData()</Mono>: rota_entries, rota_week_staff (pay
        override, taken off the week, taps), tip moves (giver or receiver), pot line amounts,
        manual shares, payees and pay adjustments; <Mono>carryWeeks()</Mono>, the week after a
        cash-up wage row left part paid (<Mono>partPaid()</Mono>: some cash paid, less than the total
        paid in all, so the rest carries into that rota week&apos;s pay, as owedRows in rotaWeeks.js
        reads it); and <Mono>potScWeeks()</Mono>, the weeks of non-zero cash_sc_entries for a source
        that feeds a pot now or fed one under a source.pot change. With a person&apos;s changes only
        their own rows count (staffIds: their entries, week rows, tip moves either side, manual
        shares, payee picks naming them, pay adjustments and wage carries; no pot line amounts and
        no service charge). The reports&apos; <Mono>candidateWeeks()</Mono> (work/rota.js) reads the same
        potScWeeks() and carryWeeks(), so a week a change counts is a week the reports work out.
      </P>
      <P>
        Reach: <Mono>reachOf()</Mono> gives a test per planned change of the venue weeks it can
        reach, which narrows past_weeks, this_week_changes and wage_weeks. A person&apos;s rules
        (already narrowed to their own rows) reach every week they are read in; a shift&apos;s the venue
        weeks with a tick of that shift or any hourly period (every period is split by the shifts on
        its week, rotaCalc&apos;s entryPieces()); source.pot its source&apos;s venue; tip rounding the venue
        weeks some pot holds money in (<Mono>potMoneyWeeks()</Mono>: service charge reaching a pot,
        potScWeeks(), or an amount other than 0 on a pot&apos;s line or a manual share; every share of
        £0 rounds to £0, so no other week moves); pot.* the venues that pot&apos;s money is in
        (<Mono>potVenues()</Mono>: a source feeding it now or under a source.pot change, its line
        amounts, manual shares or payees); role.points_multiplier the venues of the people holding
        the role in that week (staff.role_id by week). A rule reachOf() doesn&apos;t know reaches every
        venue week.
      </P>
      <P>
        Deletes: a shift ticked on any week, or on in a week with an hourly period (its shift.active
        timeline, else the live is_active in every week, read at each Monday with a period: every
        period is split by the shifts on its week, and entryPieces() skips a shift off that week),
        is switched off from the week (shift.active false) rather than deleted; so a shift made this
        week (unless this week has periods) or one off in every week with periods is deleted. A pot
        with money (amounts on its lines, manual shares, payees) or a source that fed it before this
        week (a source.pot row naming it from before this week, or a source feeding it through the
        live column with no rows, so in every week; that one counts only when the rota holds
        something before this week, fromWeekFor(null) not every_week, as in a group with nothing on
        it yet every save is for every week and a pot just made with a source ticked has only the
        live column) is switched off. A pot is deleted only from this week (no from_week, this week&apos;s
        Monday, or fromWeekFor(null) every_week): from an earlier week it is always switched off,
        with used &apos;none&apos; when it found neither money nor a source, as those rows are read as they
        are now, after an earlier switch-off may have deleted the rows that ticked sources into it
        from its week (RR2 fix 3). A pot off in a week still collects that week&apos;s source money
        (buildWeek() keeps an off pot with sources_total above 0), so either way, deleted or
        switched off, every source naming the pot (now, or in any source.pot row) is taken out of it
        from the week with a timeline change, <Mono>{'withoutPot(pot.id, { on: await potsOn() })'}</Mono>:
        a source moved into it from then goes back to the pot it fed before unless that pot is off
        then (it feeds no pot from the week that pot is off), one feeding it then feeds no pot until
        its next change, and a later move to another pot stays. A source moved into a pot for every
        week (a group with nothing on the rota) has no earlier pot to go back to, so it feeds no pot
        after the delete. A subject&apos;s own rule rows (its On, points, times, sharing, payout, and
        the source.pot rows its making wrote this week) are not use: a shift or pot just made from a
        week is deleted at once (a pot&apos;s sources given back first) and its rows go with it (ON
        DELETE CASCADE). A pot switch-off that would take source money out of a venue week whose
        shares were typed by hand is refused before anything is written:{' '}
        <Mono>typedShareWeeks()</Mono> finds the venue weeks from the start with a manual share other
        than 0, in which the pot is shared by hand (pot.distribution that week), a source of that
        venue had service charge, and the source feeds the pot before withoutPot() and not after;{' '}
        <Mono>typedShareText()</Mono> words them, by the latest week typed: before this week,
        &apos;Bar tips has shares typed by hand in w/c 23 Nov 2026 at Ware. Switch it off from w/c 30
        Nov 2026 or later, or clear those shares on the Rota page first.&apos; (the week after the
        latest one typed); this week, &apos;Bar tips has shares typed by hand in w/c 7 Dec 2026 at
        Ware. Clear those shares on the Rota page first, then switch it off.&apos; (no later week can be
        picked). The real DELETE is 422 with them, and the dry run answers typed_weeks [{"{ venue_id, venue, monday }"}] and blocked (the words, or null). Money lines
        need no such check: they are money the pot holds. DELETE ...?dry_run=true replies{' '}
        <Mono>{"{ action: 'delete' }"}</Mono> for a shift nobody used and{' '}
        <Mono>{"{ action: 'delete', changes }"}</Mono> for a pot (each source given back: rule
        source.pot, subj.source_id, from this pot, to the pot it goes back to or null), else{' '}
        <Mono>{"{ action: 'switch_off', used, ...impact, already_off, off_from }"}</Mono> (a pot&apos;s
        with typed_weeks and blocked too): used is
        what was found (&apos;rota&apos; for a shift; &apos;money&apos; or &apos;source&apos; for a pot), the impact is
        setRules()&apos;s above (a pot&apos;s changes hold its pot.active change and a source.pot change per
        source that moves), already_off says there is nothing to do from the week picked (no change
        planned at all: off in every week from then to this week and, for a pot, no source feeding
        it in any of them), and off_from, when its On has no change planned, is the week it went
        off and has stayed off since (YYYY-MM-DD; null when it is off in every week, or its On
        changes: <Mono>offState()</Mono> in routes/rota.js). A pot off from the week picked that a
        source still feeds in some week from then has already_off false, off_from set, and only
        source.pot changes. A switch-off from an earlier week than off_from moves it back
        (setRules() writes the same value from an earlier week), and a pot&apos;s sources come out
        from then too; the real one is 204. A role someone has or had cannot be deleted (422). Deleting an unused
        shift, role or pot cascades its rule rows; the role and pot checks also search the jsonb
        values (<Mono>{"value #>> '{}'"}</Mono>), as staff.role_id and source.pot hold ids without
        a foreign key.
      </P>
      <P>
        Reading: <Mono>loadRuleBook(tx, tenantId, memo)</Mono> reads the live rules and every
        rota_rule_changes row once per memo (key <Mono>'rota:rules:' + tenantId</Mono>; never
        a module variable). <Mono>book.at(monday)</Mono> gives settings, shifts, pots (with
        that week's source_ids; lines as they are now), <Mono>roleMultiplier()</Mono>,{' '}
        <Mono>potOfSource()</Mono> and rules_changed_from;{' '}
        <Mono>book.person(staff, monday)</Mono> gives a person's role, multiplier, pay and shift
        rates that week. <Mono>rulesAt(tx, tenantId, monday)</Mono> is one week, for routes.{' '}
        <Mono>loadRotaWeeks()</Mono> and <Mono>computeWeek()</Mono> use the book for every
        Monday, so the Rota page, fill wages, reports, Pepper's rota tools and the dashboard
        widgets all see each week's own rules. <Mono>loadSettings()</Mono>,{' '}
        <Mono>loadShifts()</Mono>, <Mono>loadPots()</Mono> and <Mono>loadRoles()</Mono> are this
        week's, for setup pages and editors only.
      </P>
      <P>
        Admin (<Mono>components/staff/shared.jsx</Mono>):{' '}
        <Mono>{'FromWeekField({ value, onChange, label, hint, thisWeek, every, everyHint })'}</Mono> (chips This
        week (w/c 7 Dec) and Last week (w/c 30 Nov), and Pick a week: any earlier day, a day of this
        week snaps to this week, no later week; hint is a string or a function of the week shown;
        every: the change is for every week, so no week shows as picked and the hint is everyHint,
        by default &apos;Saving for every week, so earlier weeks change too.&apos;),{' '}
        <Mono>{'useRuleSave(send, { onSaved, thisWeek })'}</Mono> (this week saves at once; an earlier
        week runs a dry run first and waits on <Mono>RuleSaveConfirm</Mono> when it reaches past
        weeks, wage weeks or replaces later changes; every week always asks; rs.thisWeek is the week
        it compares with; rs.asksEvery is true while the confirm is for every week, asked for or a
        dry run that came back every_week), <Mono>RuleWeekField</Mono> (FromWeekField with
        RuleSaveConfirm under it, in the editor&apos;s scrolling body, not the modal&apos;s footer; changing
        the week cancels an open confirm; every follows rs.asksEvery),{' '}
        <Mono>{'RuleSaveButtons({ rs, week, dated, disabled, label, grow, quiet })'}</Mono> in the
        footer (while rs.asksEvery only its &apos;for every week&apos; button shows; quiet draws Save plain
        while a delete panel has the main button), <Mono>RuleSavedNote</Mono> (only the Tip rounding
        card shows it: the other editors close on save), <Mono>DeleteButton</Mono> (the bin in an
        editor&apos;s footer) with <Mono>RuleDelete</Mono> (a panel in the body: a dry-run DELETE, again
        whenever the week changes, says which it is before anything is done; its words are
        words(reply), so they follow reply.used and reply.changes: never used, deleted with Yes,
        delete (a tip pot only from this week: with deleteThisWeekOnly the week field shows with a
        delete answer too, labelled Delete this week, or switch off from, unless the delete reply has
        every_week, and with an earlier week&apos;s switch-off whose used is &apos;none&apos;, so the week can be
        changed either way); used, with changes planned from the week picked, switched off from then with Yes,
        switch off from the week or Yes, switch off for every week (the week field then shows every
        week too), and the impact words when it reaches weeks on the rota, which show only for a week
        before this one; nothing planned, off since off_from, with the week field kept so an earlier
        week moves the switch-off back, else Close; off in every week already, with Close only; the
        editors hide their own week field and pass quiet to their Save buttons while it is open; a
        pot&apos;s switch-off whose reply has blocked, the typed shares refusal, shows blocked in red in
        the button row in place of the Yes buttons and the amber words, with the week field kept so
        a later week can be tried, and a 422 on the write shows under it; words for a reply with
        every_week drop &apos;earlier weeks keep it&apos;).
        The tip pot&apos;s words (<Mono>potSourceWords()</Mono> in TipPotsSetup.jsx, returning{' '}
        <Mono>{'{ text, none }'}</Mono>) name each source from reply.changes&apos; source.pot changes,
        for this week too, as the API plans them: &apos;Card tips (Ware) goes back to Floor tips&apos; (to a
        pot), &apos;Card tips (Ware) goes back to Floor tips until w/c 21 Sep 2026, then feeds no pot
        (Floor tips is off from then)&apos; (to a pot, with none_from), or &apos;feeds no pot&apos; (to null,
        for a delete too), with a sentence on what a source that feeds no pot does
        (<Mono>NO_POT_TEXT</Mono> in shared.jsx) when none is true (some source ends in no pot: to
        null or none_from), and say nothing of sources when none moves; the amber impact words in
        the panel leave that sentence out (ImpactWords skip), as the words above say it; a switch-off whose changes hold no
        pot.active change and some source.pot changes is a pot already off whose sources still feed
        it, with Yes, stop its sources from the week. A shift&apos;s words say what use is (ticked, or on
        in a week with hours on the rota). <Mono>useIntoView()</Mono> (returns [panelRef, buttonsRef]: confirms and
        delete panels scroll into view when they open or an answer arrives, the panel&apos;s top and then
        its button row, so the buttons show on a short tablet), <Mono>datedQuery()</Mono>, <Mono>RuleChangeList</Mono> (latest week
        first, Remove; a row with no changed_by shows only its date; read only without canRemove;
        a tip pot&apos;s On or Off has no Remove and shows <Mono>potSwitchHint()</Mono> under it
        (potSwitchSteps(), with canRemove; Rota setup&apos;s RuleChangesCard words the list for
        Manage, and without it says only that someone with Manage on Staff can undo a change);
        a person&apos;s pay rows of one week, pay type, paid per, rate and own rates, are one entry,{' '}
        <Mono>changeEntries()</Mono>, worded &apos;Pay: £11.00 an hour → £70.00 a shift&apos; with a line per
        own rate whose words change, <Mono>entryWords()</Mono>; Remove opens{' '}
        <Mono>RemoveConfirm</Mono> under the entry, which asks DELETE /rule-changes/:id?dry_run=true
        first and words the confirm with <Mono>removeText(reply, names, rows)</Mono>: blocked, the
        API&apos;s words shown in place of Yes, remove (with Close) when the Remove moves no week;
        what, the rows it takes when more than one, in a steady order (<Mono>whatRemoved()</Mono>:
        &apos;Their pay changes as one, so this removes the whole pay change from w/c 21 Sep 2026: pay
        type, paid per, rate and own rate for Lunch.&apos;, own rates by shift name); lines, for a person&apos;s
        pay each stretch of weeks from the change whose pay or own rate reads otherwise, worked out
        from their changes without the removed rows (<Mono>stretchLines()</Mono>: &apos;w/c 21 Sep to
        w/c 5 Oct 2026: Pay: £70.00 a shift → £11.00 an hour.&apos;, &apos;From w/c 12 Oct 2026: Pay:
        £80.00 a shift → £80.00 an hour.&apos; for a later rate left in place), for any other rule one
        line from the change&apos;s week with was and to (&apos;From w/c 7 Dec 2026: Online tips (Ware)
        tip pot: Patio → Bar tips.&apos;), each rule&apos;s lines by what they name, never was → was, up
        to the next change of the field the Remove keeps in rows (not a removed row, not one holding
        the same value); a
        source left in no pot names the pot that is off (off_pot: &apos;Porch → no pot (Lawn is off
        from then)&apos;, &apos;Porch → Lawn until w/c 21 Sep 2026, then no pot (Lawn is off from
        then)&apos;), and one going back into a pot that its rows show off again from a later week says until
        then too (from the list, as the API gives no none_from there); then the weeks and notes as impactText(), with NO_POT_TEXT when a
        line ends in no pot; Yes, remove makes the real DELETE),
        and <Mono>ruleNames()</Mono> / <Mono>ruleLabel()</Mono> / <Mono>ruleValue()</Mono> /{' '}
        <Mono>impactText()</Mono> for the words. impactText() gives a line per change (&apos;From w/c 30
        Nov 2026: label: was → now.&apos;, or &apos;Every week: label becomes now.&apos;; a change whose week
        picked already has the new value has no From line, and gets a line for each change of that
        field in replaces whose value differs: &apos;From w/c 23 Nov 2026: Lunch points: 2 pts → 1
        pt.&apos;, or &apos;This week: label: was → now.&apos; when the only such change starts this week; a later
        week that reads as the one before it is left to that week&apos;s line). A
        person&apos;s pay type, paid per and rate are one &apos;Pay&apos; line worded with its unit (&apos;Pay: £10.00
        an hour → £12.00 an hour&apos;), from <Mono>ruleNames({'{ person }'})</Mono>&apos;s payAt(monday):{' '}
        <Mono>payIn()</Mono> takes each field&apos;s latest change up to that week, else the live
        column, and <Mono>payText()</Mono> words it; the changes&apos; from and to override it. Each own
        shift rate (<Mono>ownRateIn()</Mono>, <Mono>ownRateText()</Mono>: &apos;£11.00 an hour&apos;, &apos;£70.00
        a shift&apos;, &apos;£70.00, not used with pay by the week&apos;, &apos;no own rate&apos;) has a line when its words
        change at the start (&apos;From w/c 14 Sep 2026: Own rate for Lunch: £11.00 an hour → £70.00 a
        shift.&apos;) and, when the pay is moved back, one for each later week of replaced pay where it
        read otherwise. A source going back to a pot that is off from a later week reads &apos;Floor tips
        until w/c 21 Sep 2026, then no pot&apos; (none_from). Then
        the weeks already on the rota by venue with &apos;, and this week too&apos; when
        this_week_changes (&apos;No earlier week on the rota changes; this week does.&apos; when only this
        week changes), each venue&apos;s span &apos;between w/c 19 Oct and w/c 30 Nov 2026&apos; when its weeks
        have gaps (fewer weeks than Mondays from first to last, <Mono>spanOf()</Mono>), else &apos;from
        ... to ...&apos;, &apos;Nothing is on the rota before w/c ..., so this applies to every week.&apos; when
        the dry run came back every_week, &apos;This changes every week, including weeks already
        paid.&apos; for Save for every week, and notes: the wage note from wage_weeks as the API gives it
        (by venue; wageWeeksText() splits the Mondays into runs of weeks in a row, a run of three or
        more as a range, shorter runs week by week, the year once when every week is in it, and the
        number of weeks when a run was put as a range: &apos;Ware (w/c 19 Oct to w/c 2 Nov, w/c 16 Nov
        and w/c 23 Nov 2026, 5 weeks)&apos;, as wage_weeks can skip a week such as one typed into the
        cash-up by hand; the words sit in the editor&apos;s scrolling body with no scroll box of their own), the tip moves
        and taps note for changes outside <Mono>PAY_ONLY</Mono> and <Mono>PAYOUT</Mono>, the carried
        tips note for those also outside <Mono>ROUNDING</Mono>, and each change it replaces (a
        week&apos;s replaced pay rows are one note with the unit: &apos;It replaces the switch to fixed pay,
        £500.00 a week, from w/c 21 Sep 2026.&apos; when the pay type changed that week, else &apos;It
        replaces the change from w/c 30 Nov 2026 (Pay: £13.00 an hour).&apos;, followed by each own rate
        that week replaced that reads otherwise than it will: &apos;Own rate for Lunch: £70.00 a shift
        from w/c 21 Sep 2026 is removed; it is £11.00 an hour from w/c 14 Sep 2026.&apos;), and{' '}
        <Mono>NO_POT_TEXT</Mono> when a source is left feeding no pot (to null, or none_from). This
        week comes from GET /setup&apos;s this_week (Rota setup, Tip pots, Roles) or the staff row&apos;s
        this_week (Staff); the browser&apos;s date stands in only until it has arrived. Editors send only
        the fields that changed (Tip rounding only the one changed, a pot only when its sources were
        ticked or unticked; the API compares again), except that Staff sends the whole pay, from the
        form, when any part of it changed: pay type, paid per and rate (<Mono>PAY_GROUP</Mono>) and
        the whole shift_rates list as the form shows it (<Mono>formRates()</Mono>: the form&apos;s rates
        when paid hourly or per shift; none when the form moves the pay away from that; else the
        person&apos;s, hidden; <Mono>ratesEdited()</Mono> says whether they differ from the person as
        loaded), as the API&apos;s RULE_GROUPS moves them together. The Rota page&apos;s Tips panel, with no
        pot on the week, says &apos;No tip pots set up yet&apos; when no_pots.pots is 0, else that every pot
        is off that week, and when no_pots.sc_total is above 0 how much goes to no pot (&apos;this
        week&apos; for this week, else &apos;in w/c 30 Nov 2026&apos;); for a week before this one it says to
        switch a pot on from that week or an earlier one with its sources ticked, else from this
        week (this week is the browser&apos;s, thisMonday(): the pay reply carries none). Rota
        setup has the Tip rounding card, the shift editor (points, times and On apply from; the
        field is On the rota), the Rota settings card (every week) and the Rule changes card; the tip
        pot editor, the role editor and the Staff editor (Role and pay apply from; the person&apos;s
        changes) use the same parts. The Rota page&apos;s pay and tips show <Mono>RulesInForce</Mono>{' '}
        from rules_changed_from. The tip pot editor (<Mono>PotEditor</Mono>) is drawn after
        TipPotsSection&apos;s space-y-3 section, not in it: a Modal (fixed inset-0) in a space-y box takes
        a top margin and its overlay starts 12px down.
      </P>
      <P>
        Pepper: <Mono>update_staff_member</Mono> takes from_week (default this week; a later week
        is the API&apos;s 422, passed on), runs the change as a dry run to write its card and pins the
        week. The card&apos;s role and pay lines start from the start week&apos;s value (changes[].from),
        and both sides take the fields the change leaves alone as the start week has them
        (<Mono>personAt()</Mono> / <Mono>personIn()</Mono> in ai/tools/rota.js, from GET
        /staff&apos;s changes), so a rate dated back across a change of pay type or fixed pay basis
        reads &apos;Pay: £10.00 an hour → £12.00 an hour&apos; and its week line &apos;earlier weeks keep pay
        £10.00 an hour&apos; (the week before the start); a picked week that became every week reads
        from at that week, not this week&apos;s value.
        The week line is &apos;From w/c 12 Oct 2026; earlier weeks keep ...&apos; (&apos;From w/c 7 Dec 2026
        (this week); ...&apos;), or &apos;For every week: Jo has nothing on the rota before w/c ...&apos;; a
        field the dry run leaves out already has the value in every week from the week picked and
        is said so (&apos;Jo is already on £16.00 an hour in every week from w/c 12 Oct 2026, so that
        stays as it is.&apos;), with a 422 &apos;..., so nothing changes.&apos; when nothing moves; a warning
        &apos;Changes 3 weeks already on the rota; wages already filled for 2 of those weeks stay as they
        are until filled again from the Rota page.&apos;; and one line per later change it replaces, a
        week&apos;s pay type, paid per and rate as one line with the unit the weeks from it had
        (<Mono>payWords()</Mono>): &apos;This replaces the change from w/c 21 Sept 2026 (fixed pay,
        £500.00 a week), which is removed.&apos; when it switched the pay type, else &apos;(pay: £13.00 an
        hour)&apos;, followed by each own rate that week replaced that reads otherwise (&apos;Own rate for
        Lunch: £70.00 a shift from w/c 21 Sept 2026 is removed; it is £11.00 a shift from w/c 14 Sept
        2026.&apos;, &apos;... is removed; there is none from w/c 14 Sept 2026.&apos; when the start has none,
        or &apos;Own rate for Lunch, taken off from w/c 21 Sept 2026: that change is removed; it is
        £11.00 an hour from w/c 14 Sept 2026.&apos;; a change that had taken one off with none at the
        start reads the same both ways and is left out). Pay type, paid per, rate and own rates
        move together (the API fills in the ones not sent, each own rate at its value in the start
        week, as Pepper sets none), so the Pay line keeps the start week&apos;s unit in every week from
        it, and an own rate whose words change at the start has its own line, only its unit
        changing (&apos;Own rate for Lunch: £11.00 an hour → £11.00 a shift&apos;). The week line names the
        own rate the weeks before keep (staffWeekLine(): changes[].kept) when nothing else is named
        or it differs from the start week&apos;s (&apos;From w/c 14 Sept 2026; earlier weeks keep own
        rate for Lunch £11.00 an hour.&apos;). When the start week already has the pay asked
        for, the change only moves later pay back (<Mono>staffImpactLines()</Mono>): a line for each
        later week it replaces whose pay reads otherwise, &apos;From w/c 21 Sept 2026: Pay: £500.00 a
        week → £10.00 an hour&apos; (<Mono>weekName()</Mono> adds &apos; (this week)&apos; for this week), and
        for each own rate a line for each later week of replaced pay (pay type, paid per, rate or
        own rate rows) where it reads otherwise, a run of weeks reading the same once (&apos;From w/c
        21 Sept 2026: Own rate for Lunch: £11.00 a shift → £11.00 an hour&apos; where the pay type was
        switched there). The warning (<Mono>impactWarnings()</Mono>) ends &apos;, and this week
        too&apos; when this_week_changes from an earlier week, or is &apos;No earlier week on the rota
        changes; this week does.&apos; when no earlier week changes but this week does. run() reports from the save&apos;s reply: changes (only what it wrote), from_week
        (&apos;w/c 12 Oct 2026&apos;), unchanged (the fields already set) and &apos;Nothing changed.&apos; when
        nothing moved.
      </P>
      <H3>Frontend</H3>
      <P>
        <Mono>RotaGrid</Mono> holds a local draft of the week in the current mode only and
        saves it with one PUT. Drafts are kept in a module-level <Mono>draftCache</Mono> keyed
        by venue, week and mode, so switching weeks does not lose edits; saving or discarding
        clears it. Entries from the other mode are counted in a notice and are replaced on
        save. What a tap puts in is one choice above the grid for everyone (<Mono>rota-brush</Mono>, kept for the
        visit in <Mono>lastBrush</Mono>); a tap adds an entry with that status, removes one already in that status, or
        switches another status to it. The sentences the People pages open with, and pay in words, are in{' '}
        <Mono>components/staff/rotaWords.js</Mono>. Status codes, names and the colours the printout and image
        use live in <Mono>ENTRY_STATUSES</Mono> in rotaExport.js (<Mono>solid</Mono> for tiles,{' '}
        <Mono>soft</Mono> for hourly boxes); the grid's own Tailwind classes are{' '}
        <Mono>STATUS_CLS</Mono> / <Mono>STATUS_SOFT</Mono> in rota.jsx, and the two must stay the
        same colours. Hourly cells open <Mono>PeriodEditor</Mono>, which validates overlap client-side
        with the same rule as the API (<Mono>periodProblem()</Mono>). Permissions come from{' '}
        <Mono>/me</Mono> via <Mono>useRotaPerms()</Mono>.
      </P>
      <P>
        Export: <Mono>components/staff/rotaExport.js</Mono>, no libraries.{' '}
        <Mono>buildRotaSheet()</Mono> turns the grid's current entries (the draft, flagged as such
        when unsaved) into the sheet the grid shows, without its buttons, roles and totals: a row
        per person (name only), the days across with the shifts under each day (the grid's own
        columns: active shifts plus any old one the week uses), and per cell an ON / status tile
        or OFF per shift (day parts), the periods in a tinted box with a status badge (hourly), or
        one hatched LEFT / AWAY tile for a day off the rota. <Mono>printRota()</Mono> writes{' '}
        <Mono>rotaHtml(sheet)</Mono> (A4 landscape <Mono>@page</Mono>) into a hidden{' '}
        <Mono>srcdoc</Mono> iframe and calls its <Mono>print()</Mono>, so the PDF comes from the
        browser's "Save as PDF". <Mono>saveRotaImage()</Mono> draws the same sheet on a 2x canvas
        (<Mono>drawRotaCanvas()</Mono>, white background, rounded tiles) and downloads a JPG
        (<Mono>image/jpeg</Mono>, quality 0.92), or on touch devices uses{' '}
        <Mono>navigator.share</Mono> with the file when <Mono>canShare</Mono> allows it.
      </P>
      <P>
        Closed days: <Mono>services/openDays.js</Mono> exports{' '}
        <Mono>resolveOpenDaysForWeek(tx, tenantId, venueId, dates)</Mono> (exception, then date
        override, then weekly template), shared by Cash-up's week-detail and the rota's{' '}
        <Mono>GET .../weeks/:week</Mono> so both agree on which days are closed.{' '}
        <Mono>visibleRotaDates({'{'} week, entries, hideClosed {'}'})</Mono> in rotaExport.js drops
        dates not in <Mono>open_dates</Mono> unless an entry falls on them; <Mono>RotaGrid</Mono> calls
        it with <Mono>hide_closed_on_rota</Mono> and <Mono>buildRotaSheet()</Mono> with{' '}
        <Mono>hide_closed_on_print</Mono>. A closed day that stays visible is labelled Closed.
      </P>
      <P>
        Totals: the printout and image never have them (the Week column and the On shift row
        are on the grid only). Migration 194 dropped <Mono>rota_settings.hide_totals_on_print</Mono>{' '}
        (migration 114), the Rota setup switch that used to leave them out.
      </P>
      <H3>Modules, nav, dashboard</H3>
      <P>
        New module group <Mono>staff</Mono> ("Staff &amp; rota"): <Mono>staff</Mono>,{' '}
        <Mono>rota</Mono>, <Mono>rota_pay</Mono> and <Mono>rota_tips</Mono> (owner/admin only by
        default), <Mono>rota_dashboard</Mono>. Migration 118 split tips out of{' '}
        <Mono>rota_pay</Mono>: each role's <Mono>rota_tips</Mono> started equal to its{' '}
        <Mono>rota_pay</Mono>. Every pay-payload response goes through{' '}
        <Mono>redactWeek()</Mono> (<Mono>rota.js</Mono>), which uses{' '}
        <Mono>permissionLevel(req, key)</Mono> (<Mono>middleware/auth.js</Mono>, also behind{' '}
        <Mono>requirePermission</Mono> and the new <Mono>requireAnyPermission</Mono>) to drop row
        pay fields and <Mono>totals.pay</Mono> without <Mono>rota_pay</Mono>, or tip fields, tip
        totals, <Mono>pots</Mono> and <Mono>moves</Mono> without <Mono>rota_tips</Mono>, and adds{' '}
        <Mono>access: {'{'} pay, tips {'}'}</Mono>. <Mono>useRotaPerms()</Mono> exposes{' '}
        <Mono>canSeePay/canEditPay</Mono> and <Mono>canSeeTips/canEditTips</Mono>. The migration adds a "Staff" nav section after "Service"
        for tenants that already have a nav tree; the standard menu for new tenants and{' '}
        <Mono>ROUTE_CATALOG</Mono> have the five routes (since 22 Nov 2026 their page records in{' '}
        <Mono>shared/nav/rota.js</Mono>). The dashboard is a
        third <Mono>DashboardPage</Mono> config: <Mono>hs_dashboards.kind = 'rota'</Mono>,
        mounted at <Mono>/api/rota-dashboards</Mono>, widget types <Mono>rota_grid</Mono>,{' '}
        <Mono>rota_today</Mono>, <Mono>rota_week_pay</Mono>, <Mono>rota_tips</Mono>{' '}
        (CHECK constraint and <Mono>ROTA_WIDGET_TYPES</Mono>, now in{' '}
        <Mono>components/staff/rotaWidgets.jsx</Mono>; since migration 152 any dashboard
        can hold them, see Dashboards (shared widgets)). Navigation is the shared dashboard
        navigator. The
        tips widget has three widget options (<Mono>hs_dashboard_widgets.settings</Mono>):{' '}
        <Mono>hide_pots</Mono>, <Mono>hide_shares</Mono>, <Mono>hide_moves</Mono>, passed to{' '}
        <Mono>RotaTipsTable</Mono> as <Mono>sections</Mono> (the Rota page shows all three).{' '}
        <Mono>TipsHeader</Mono> shows <Mono>totals.tips_in</Mono> when{' '}
        <Mono>settings.hide_shares</Mono> and not <Mono>hide_pots</Mono>, else{' '}
        <Mono>tips_shared</Mono>; the Rota page draws it with no widget. <Mono>hide_pots</Mono>{' '}
        also hides <Mono>TipsLeftNote</Mono>, which sits in the pots part.
      </P>
      <H3>The rota on the phone (/mobile/rota)</H3>
      <P>
        <Mono>pages/mobile/MobileRota.jsx</Mono> (route in <Mono>routes/rota.jsx</Mono>, shell{' '}
        <Mono>mobile</Mono>; hub tile <Mono>rota</Mono> in <Mono>mobile/registry.js</Mono> with{' '}
        <Mono>module: 'rota'</Mono>). It reads <Mono>GET /api/rota/venues/:id/weeks/:week</Mono>{' '}
        through <Mono>useRotaWeek()</Mono> (query key <Mono>['rota-week', venue, week]</Mono>, the
        grid's), lists people from the week's <Mono>staff</Mono> (never <Mono>cash_staff</Mono>),
        honours <Mono>off_days</Mono> and <Mono>visibleRotaDates()</Mono>, and sums worked minutes
        (status <Mono>on</Mono> only) for display. Views: by day, by person, me (the person picked is
        kept per venue in <Mono>localStorage</Mono> <Mono>maca_rota_me:&lt;venue&gt;</Mono>,
        defaulting to a staff name equal to <Mono>/me</Mono>'s <Mono>full_name</Mono>: logins
        aren't linked to staff records). The view is kept in <Mono>maca_rota_view</Mono>, the venue
        in <Mono>maca_staff_venue</Mono> (the staff pages').
      </P>
      <P>
        With rota Manage (<Mono>useRotaPerms().canEditRota</Mono>) a person's day opens{' '}
        <Mono>DaySheet</Mono>: per shift Off / On / Sick / Holiday (<Mono>pto</Mono>) in day-parts
        mode, periods with <Mono>TimeSelect</Mono> and <Mono>periodProblem()</Mono> in hourly mode.
        Save calls <Mono>PUT .../weeks/:week/entries</Mono> with every entry of the week (both modes,
        so nothing made in the other mode is dropped), only that person's day in the current mode
        replaced, entries on off-rota days left out as the grid does, and no{' '}
        <Mono>removed_staff_ids</Mono> (who is off the week stays as it is). It then invalidates{' '}
        <Mono>rota-week</Mono> and <Mono>rota-pay</Mono>. No new route.
      </P>
    </section>
  )
}
