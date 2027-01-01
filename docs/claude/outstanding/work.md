# Outstanding: work

What is not built, known limits and follow-ups in this area (`docs/claude/areas/work.md`). A new item takes the next number after the highest in any file of this folder. Check the live code before calling anything pending. The plan itself, step by step, is `docs/PROCESS_FLOWS.md` section 12.

**880. Process flows: what comes after step 1** *(31 Dec 2026, changed 1 Jan 2027, `docs/PROCESS_FLOWS.md` 12)*
- Step 1 is built (the steps of a recipe and of processes of the group's own, on the page and by Pepper). Nothing after it has been asked for.
- Steps 0 (times on booking statuses) and 7 (labels by state) lean on nothing. Steps 7 and 8 are the shortest way from here to something a kitchen uses every day: today's prep and thaw list.
- Waiting on the owner: whether the group's recipes have ingredients and typed methods, and which venue tries it first.
- The plan was changed on 31 Dec 2026 after a real kitchen's documents were tried on it (section 15). They are the owner's and not in the repository.

**881. Process flows: what the plan could not settle** *(31 Dec 2026, `docs/PROCESS_FLOWS.md` 15)*
- Whether cooks open a card in service, how good "what is ready" is when nobody taps the last tub, and how long the hands' part of a step takes: only use can tell.
- The list of steps was dragged by mouse and by a browser's stand-in for a finger, not yet on a real tablet.
- The research comes from search extracts (`docs/process-flows-research/README.md`).
- Notes found out of date on the way are listed in the plan's 15.1 and were not changed.

**882. How we work: limits of step 1** *(1 Jan 2027)*
- Deleting a recipe deletes its steps, a checked process included. The question says so; nothing brings them back.
- A copied recipe starts without steps, and a recipe pack between groups doesn't carry them.
- The Recipes page has no link to a recipe's steps, and the steps none to the recipe.
- A save takes effect at once for everyone: "Checked" is only a mark until publishing (step 5).
- No history of a process: the last save counts, and Pepper's Undo goes one change back.
- A variation follows its head recipe whole or not at all.
- While a station has many very short steps, the clock draws them in two rows so that their numbers can be read: that isn't two at once.
- Nobody sees a process on the phone or on paper yet (step 2), and no report reads them.

**883. Pepper and the kitchen flow: what it leaves to the page** *(1 Jan 2027; built on the owner's yes, `docs/claude/areas/kitchen.md`)*
- A station that isn't there yet, what a kitchen screen shows, a flow's timers, the order of the flows, and where a box stands in the picture.
- It can't try a change in the test kitchen: the card says what will happen, a person tries it there.
- No clock: "switch to Quiet at nine" isn't kept (Pepper has no reminders or schedules for a change).
- A flow that tells more than 200 mixes of type, stream and till apart is looked at one of those at a time, and the card says so.
- A new shared flow is at once in use at a venue that has no flow of its own (one whose Kitchen screens were never opened); its card doesn't say so.

**884. A station switched off stops new dishes, where the pages promised they pass through** *(found 1 Jan 2027; the words are corrected, the behaviour is as it was)*
- With Grill, then Cold, then Pass and Cold's In use off, a new dish goes to Grill and never reaches the Pass. With the first station off it reaches none. Only dishes already on their way pass the closed station.
- The owner's to decide: leave it (a closed station needs a flow without it), or have the kitchen join the links round a station that is off (`flowsWithLinks()` in `kitchenSvc.js`, the same for the venue hub and the designer).
- The designer's Check a dish reads the menu's draft, while the tills send a dish with its published section.
