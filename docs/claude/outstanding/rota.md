# Outstanding: rota

What is not built, known limits and follow-ups in this area (`docs/claude/areas/rota.md`). Item numbers are the old CLAUDE.md numbering, kept so earlier references still work; a new item takes the next number after the highest in any file of this folder. Check the live code before calling anything here pending.

**66. The phone rota's Me view guesses who you are** *(25 Nov 2026)*
Logins (`users`) aren't linked to staff (`cash_staff`), so Me picks the staff member whose name equals the login's full name, else asks once per phone (kept in the browser). A link between the two (set on the Staff page or by an invitation) would let Me, notices of your shifts and shift swaps know for sure. Pay and tips aren't on the phone rota.

**146. Rule changes for a later week (a pay rise from 6 April)** *(9 Dec 2026, rota rules by week, migration 342; the owner said not now)*
- A rule changes from this week or an earlier week; a later week is refused (422 'Pick this week or an earlier one'), so a planned rise is made in its own week. That keeps the live columns meaning this week, which the Staff page, Pepper's lists, the catalogue's setup subjects and Cash Recon's wage seeding rely on.
- Building it: a weekly roll-forward job that writes the live column when a planned week comes (in system mode, per tenant, idempotent), `setRules()` keeping planned rows when an earlier week is changed, a Planned group with Remove in Rule changes and the Staff editor, and every reader of the live columns checked (they would show the plan early). About an hour.

**147. Cash Recon's wage list edits use the pay set now, on any week** *(9 Dec 2026, migration 342; cash area code; widened the same day after review)*
- Three edits of a week's Cash Recon wage list read `cash_staff`'s pay as set this week (`staff` from `GET /cash-recon/config`, a `SELECT *` with no week), so on a past week they use today's rate, pay type and pay method, not that week's:
  - starting a wage week by hand seeds each person from `defaultWageEntries()` / `wageEntryForStaff()` (`admin/src/pages/CashRecon.jsx`, about lines 179-224);
  - typing a Total refills Bank with `splitPay(total, staff.pay_method, staff.bank_amount)` (`setTotal()` in `admin/src/components/cashRecon/WagesTable.jsx`, about line 216);
  - adding a person to the list fills their row through `wageEntryForStaff(member)` (`addEntry()` in `WagesTable.jsx`, about line 283).
- Effect: the bank/cash split stored for that week is wrong when the person's Paid by changed since, and from it the carried owed into the next rota week's pay (`total - bank_amount - cash_amount` of a part-paid row, `owedRows`); a hand-started or added row also gets today's rate (and, for someone paid by the week, today's total). Cash variance is unaffected (it sums `cash_amount` only, which these edits don't change). Bank shows on the Wages page and `/mobile/wages`, so the refill can be seen and corrected there; the Cash Dashboard wage widgets hide it unless their Show bank transfer option is on.
- Fill Cash Recon wages from the Rota page is exact (it writes each week's own pay and bank part). Fix: a per-week staff pay payload for the editor (for example `GET /cash-recon/config?week=` or a rota route with `book.person(staff, monday)` for each person), which `defaultWageEntries()`, `setTotal()` and `addEntry()` all read instead of the live columns.

**148. Report fields that read shift times or a source's pot as they are now** *(9 Dec 2026, migration 342; reports and cash areas)*
- `rota.entries` Starts and Ends for a day-part tick are `COALESCE(entry time, shift time)` with the shift's times now (`api/src/reports/catalogue/staff.js`), so a shift whose times changed from a week shows its new times on earlier weeks' rows. Display only: hours and pay come from the worked-out subjects, which use each week's times.
- `cash.sc_sources`' Tip pot it feeds (`catalogue/cash.js`) is `cash_sc_sources.tip_pot_id`, the pot each source feeds this week. Which pot a source fed in an earlier week is in the rota subjects (`rota.pot_weeks`), not in this link.

**149. Rota data that still changes past weeks** *(9 Dec 2026, found while planning rules by week; not changed there)*
- Setting a leaving date deletes that person's entries after it, and adding an off-rota period deletes their entries in it (`PUT .../staff/:id/leaving`, `POST .../off-periods`; the dry run counts them), past days included, so a leaving date or period put in late takes worked shifts out of weeks already paid.
- Switching Rota mode (day parts or hourly) applies to every week, and saving a week afterwards replaces the week with the new mode's entries only, so the other mode's entries of that week are dropped. Both are data, not rules, so `rota_rule_changes` doesn't cover them.

**150. Small limits of rules by week** *(9 Dec 2026, migration 342)*
- In a group with hourly periods (entries without a shift) before the deploy's week, migration 342 records each shift switched off at the deploy as on before that week and off from it, because only hourly periods counted a switched-off shift and they must keep doing so in past weeks; other groups get no rows, and off holds for every week as before. Those groups see the Rota page's rules line (Worked out with the rules in force that week, changed from w/c ...) on every week from the deploy, and the change in Rule changes with its date and no name (`changed_by` NULL). Removing it puts the shift back on the rota in every week.
- In the Staff editor, Remove on a role or pay change reloads the person's role and pay into the form, so role and pay edits not yet saved are lost (name and other fields stay).
- Adding a person is not dated: their first role and pay apply to every week, which is right while nothing of theirs is on the rota. Copying a person's pay from someone else's history isn't offered.
- Pot lines (their names, kinds and order) and roles' names and Active apply to every week; a line's kind can't change once it has amounts.
- Pepper's Change a staff member is the only Pepper tool that changes a rule by week; tip rounding, shifts, roles and pots are changed on the Rota setup pages only.
- Only the Tip rounding card shows a note after saving (Saved from w/c ..., or Nothing is on the rota before w/c ..., so this applies to every week): the shift, pot, role and Staff editors close on save. A save for this week skips the dry run, so a change that turned into every week (nothing on the rota before) says so only there. Showing `RuleSavedNote`'s words for a few seconds after a modal closes would cover it.
- With View on Staff a person's record can't be opened (the Staff list's rows are disabled without Manage), so their Role and pay changes aren't shown, although `GET .../staff` (Staff view) sends them. Opening the record read only (`ReadOnlyFieldset`, no Save or Remove) would show them.
- The Rota page's rules line names Rota setup's Rule changes even when the latest change of the week was someone's role or pay, which is listed in their record on the Staff page.

