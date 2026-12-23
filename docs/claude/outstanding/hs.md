# Outstanding: hs

What is not built, known limits and follow-ups in this area (`docs/claude/areas/hs.md`). Item numbers are the old CLAUDE.md numbering, kept so earlier references still work; a new item takes the next number after the highest in any file of this folder. Check the live code before calling anything here pending.

**761. Food safety and checklists: what the redraw left** *(noted 23 Dec 2026, Counter step 7)*
- A tablet left open overnight stays on yesterday, with a line saying a new day has begun and a button to go to it. Somebody who doesn't read the line logs the morning's readings on yesterday (before, they went there without the line).
- Two people who each log the first reading of the day at the same moment, at a unit with no check times, still make two readings.
- Loyalty and Gift vouchers, Settings: what is typed while the save is on its way is put back to what was saved. `useSavedDraft()` (`admin/src/hooks`) is the cure, as in the menu editor.

**770. Readings marked wrongly before 23 Dec 2026 keep the wrong mark.** Until then, writing a corrective action or a note on a logged fridge, freezer or hold reading judged it again by comparing text (`areas/hs.md`, the entry on `withinRange()`). The temperatures, actions, notes, names and times are right; only `is_within_range` on `fs_temp_logs` and `fs_hold_checks` can be wrong. Putting them right changes live food safety records, so it waits for the owner's yes. If it is yes: a migration that changes only rows with an action or a note whose mark differs from the number comparison and equals the text one (`(temperature_c::text > max_temp_c::text COLLATE "C")`), so that a reading judged by older limits isn't touched, with a count of what it changed.
