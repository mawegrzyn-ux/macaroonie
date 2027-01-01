# Outstanding: hs

What is not built, known limits and follow-ups in this area (`docs/claude/areas/hs.md`). Item numbers are the old CLAUDE.md numbering, kept so earlier references still work; a new item takes the next number after the highest in any file of this folder. Check the live code before calling anything here pending.

**761. Food safety and checklists: what the redraw left** *(noted 23 Dec 2026, Counter step 7)*
- A tablet left open overnight stays on yesterday, with a line saying a new day has begun and a button to go to it. Somebody who doesn't read the line logs the morning's readings on yesterday (before, they went there without the line).
- Two people who each log the first reading of the day at the same moment, at a unit with no check times, still make two readings.
- Loyalty and Gift vouchers, Settings: what is typed while the save is on its way is put back to what was saved. `useSavedDraft()` (`admin/src/hooks`) is the cure, as in the menu editor.

**770. Some readings marked wrongly before 23 Dec 2026 may keep the wrong mark.** Migration 406 put right the ones the fault can be shown for (`areas/hs.md`, the entry on `withinRange()`). On the server (23 Dec 2026, 17:33Z) it changed none, and left 757 fridge and freezer readings, all of the third kind below; no hold checks. The rest it left and counted in the deploy's log, in three figures. *Likely the fault*: marked in range, outside the limits, with a corrective action, but the unit was changed since (reordering the list changes every unit in it) and the check time was logged more than once, which carries the old action onto the new reading. *May have been*: with only a note, marked out of range on a unit changed since, or stored exactly on its limit (one decimal is kept, so it may have been logged just past it). *Only differ from the limits of today*: the limits were changed after the reading. No history of limits is kept, so nothing can settle these. Putting one right by hand judges it by the limits of today: `PATCH` with the same `temperature_c` keeps the name and time; logging it again on the page replaces them, and adds a second reading where there is no check time.

**795. Food safety manuals: planned, not built** *(28 Dec 2026, `docs/FOOD_SAFETY_MANUALS.md`)*
- A digital Safer food, better business and its counterparts in France, the Netherlands, Spain and Italy (the owner's order, 28 Dec 2026; the US was researched and is not planned for now): one framework model, a library, building and uploading a manual, the group's and each venue's own manual, the diary, reviews, staff reading and papers, head office's view, an inspector's view, records kept seven years by default. Seventeen steps in four waves (section 10). No code, no migration and no table exists.
- The owner answered the eight questions on 28 Dec 2026 (section 12, with their words). Building has not been asked for: it starts on the owner's word, wave A first.
- Still to hear from the owner: whether a venue trades in the Netherlands before 1 April 2027 (its template would then come before France's), and whether any group has a central kitchen that supplies its venues.
- For the owner to send before step 5: the letter to the FSA (`docs/manuals-research/fsa-letter-draft.md`) on the date in its credit line and how its "keep the style" condition applies to an app. And an adviser to find in each country before its template ships.
- The books were written for one small kitchen and the tenants are franchise groups (section 3.15): France's guide leaves chains out, the Dutch inspectorate audits a chain at its head office, and the EU's acrylamide rule asks a franchise for records. The group's own layer and head office's check of each venue carry that; what a chain owes in each country is an adviser's question.
- The screen sketches and the countries side by side are on the owner's private artifact "Food safety manuals plan".
- Before a step is built, its rule is written down and attacked once; the plan's estimates don't include that.

**796. Food safety manuals: what the research could not confirm** *(28 Dec 2026, `docs/manuals-research/`)*
- The reports were checked a second time on 28 Dec 2026 against twenty official sites the owner allowed; each report ends with what was confirmed, corrected and left open, and the design document's sections 3.1 and 3.14 sum it up. Nothing goes into a template before it is read at the source and an adviser of that country has checked it.
- Five sites refused automated reading and were left alone: Légifrance, EUR-Lex, Italy's health ministry, the Dutch law database, and the BOE for one order of 1989. So no French or Dutch law text was read in its own words, the Commission's 2022 Notice and Regulation 2021/382 are still search extracts, and Spain's 25% frying oil limit is known only as Madrid states it. A person reading those pages in a browser would settle them.
- Not covered at all: Italy's regions, Catalonia, Andalusia and Valencia, every US state and city. Their sites were not asked for.
- Not seen: the inside of the Dutch code of November 2026 and of FIPE's manual (both sold on paper; KHN's own overview and forms were read, and FIPE's index).
- No authority in the six countries says what a signature on a screen is, or whether records kept only in an app are accepted. France's DGAL, Madrid and the UK's Code of Practice come nearest (section 3.11).
- The FSA's pack carries no date or version, and its credit line needs one: ask the FSA (question 4).
- Found on the way, not part of the plan's steps: the allergen list is the EU's 14 everywhere (`shared/menuTags.js`), and the US has 9 (menus); a food label's use-by date could follow the "kept once made" limit (`shared/foodLabels.js`, recipes); no venue has a country, region, language or unit (core).

**901. Weekly and monthly checklists: what their day doesn't do yet** *(1 Jan 2027, `shared/checklistDue.js`)*
- A day the venue is closed doesn't move it: one to be done by Sunday, at a venue closed on Sundays, is asked for on the closed Sunday. Help says to pick an earlier day.
- Only one day for each checklist. Two a month, or every second week, is two checklists.
- One missed altogether is late only to the end of its week or month: the next one then starts, and the missed one is seen in the reports (Checks by day) and nowhere on To do. One left at the end of the week or month is never late for that reason.
- While one is late, phones get the late notice once a day and its managers the escalation, as for any task that is late (`services/notices.js`). Before 1 Jan 2027 these checklists never went late.
- It joins Today's list 7 days before its day for a monthly one and 2 for a weekly one (`ASKS_BEFORE`), the same for everyone. Before that it isn't on the list, so Pepper can't skip or snooze it there; it can be ticked.
- Pepper reads the day and can't change it (`shared/pepperGaps/hs.js`, hs.checklist-change).
