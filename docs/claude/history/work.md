# How we work (process flows): what shipped

Completed work in this area, oldest first. Reference only: for how things work now read `docs/claude/areas/work.md` and the code. A later entry can supersede an earlier one. The plan is `docs/PROCESS_FLOWS.md`.

New entries: a few lines each (what shipped, the migration number, the date, where the code is). No test tallies.

- **Process flows: the plan** (31 Dec 2026, no code): `docs/PROCESS_FLOWS.md`, its research in `docs/process-flows-research/` and pictures in `docs/mockups/process-flows/`.
- **Step 1: the steps of a recipe, on the page and by Pepper** (1 Jan 2027, migration 444; plan 12.1). The owner's words: "Build step 1, but i want this processes and flows to be configurable by users, UI or pepper". The group's stations (`work_stations`), and the steps of each recipe or of a process of the group's own (`work_processes`), at `/how-we-work`: parts made one after another or side by side, a station, hands and waiting, what goes in, what is missing, a clock, Undo, and a variation that follows its head recipe until it has steps of its own. Pepper reads, writes and changes all of it with a card and Undo, which is the typed-method part of the plan's step 3. Rules in `shared/work/steps.js`.
