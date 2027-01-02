# How we work (process flows)

Covers: the group's stations and the steps of each recipe, or of a process of the group's own (taking in a delivery), on the page `/how-we-work`, on the phone, on paper and by Pepper, and each station's own page; the rules in `shared/work/`. Later steps (charts, publishing, a venue's differences, the kitchen's cards, the live restaurant's cooks) are in the plan, `docs/PROCESS_FLOWS.md`: read its sections 4, 5, 8 and 12 before building one.

Key files and mistakes to avoid for this area: read it before changing code here. What shipped and when is in `docs/claude/history/work.md`, what is left in `docs/claude/outstanding/work.md`; the index of all areas is in `CLAUDE.md`.

The words: on screen it is "How we work", one of them is a "process" ("steps" when it is a recipe's). In code the area is `work`, tables `work_*`. Never a variable called `process`: that is Node's own. "Flow" already means kitchen flows and order flows.

## Key files

Under **API**, `src/...` means `api/src/...`; under **Admin portal**, `src/...` means `admin/src/...`. Other paths are from the repo root.

### Shared

- `shared/work/steps.js` (public; step 1, 1 Jan 2027, migration 444): what a process holds and every rule about it. `STATION_TYPES`, `STATION_COLOURS`, `STARTER_STATIONS`, `STEP_KINDS`, `LIMITS`; `docShape()` (what makes it no process), `docProblems()` (what is missing, `stops` keeps it a draft), `timesOf()`, `untimedSteps()` and `clockOf()`, `timeSays()` and `timeWords()` (a total, a sentence), `stepTimeText()` / `parseStepTime()` (a box, a row), `startingWait()`, `linesLeftOut()`, `takesGone()`, `stepNo()` / `stepName()` / `partName()`, `moveStep()`, `movePart()`, `nudgeStep()`, `copyDoc()`, `newId()`. The document is described at the top of the file.
- `shared/work/book.js` (step 2, 2 Jan 2027): what is read beside the steps. `goesIn()` (what goes in at a step, with the recipe's amount), `makesWords()`, `stepsAt()` / `stepsWords()`, `photosOf()`, and a station's own page: `stationPage()`, `pageWritten()`, `kitLine()`, `PAGE_LIMITS`. Test: `shared/test/work-book.test.mjs`.
- `shared/test/work-steps.test.mjs` on `shared/test/data/lantern-street.mjs`, the made-up restaurant of the plan's section 11: one set of examples for every later step. Its figures are made up.
- `shared/nav/work.js`, `shared/registry/work.js`, `shared/pepperGaps/work.js`.

### API

- `migrations/444_work_recipe_steps.sql`: `work_stations`, `work_processes`, the menu link after Recipes.
- `migrations/455_work_station_page.sql`: `work_stations.page`. A step's picture is in `work_processes.doc`.
- `src/services/workSvc.js` (public): the only reader and writer of both tables. `loadStations()`, `saveStations()`, `kitchenNames()`, `loadStationPage()`, `saveStationPage()`, `loadWorks()`, `loadWork()`, `saveWork()`, `deleteWork()`, `lockWork()`.
- `src/routes/work.js` (`/api/work`), `src/areas/work.js`, `src/venueAccess/work.js` (reads open, changes the group's), `src/reports/catalogue/work.js` (the reports area's file: a decision only, no report yet).
- `src/routes/workDraft.js` (`POST /api/ai/work/recipes/:recipeId/draft`) and `src/services/workDraftAi.js` (step 3, 2 Jan 2027): Pepper's first draft of one recipe's steps, saved by nobody. `draftSteps()`, `toDraft()`. Test: `api/test/work-draft.test.mjs`.
- `src/services/workSaid.js`: what a typed method says, read by code, once a recipe (`readMethod()`): `secsSaid()` (every length of time in it), `saysIt()` (whether a quote stands in it whole), `figuresNotSaid()` (times, temperatures and counts it doesn't have). Test: `api/test/work-said.test.mjs`, a table of ways cooks write.
- `src/ai/tools/work.js`: Pepper's `find_processes`, `process_steps`, `write_process`, `change_process`, `change_stations`, `station_page`, `change_station_page`, `delete_process`, all through the routes.
- Tests: `api/test/work-recipe-steps.test.mjs`, `work-pepper.test.mjs`, `work-page-words.test.mjs`, `work-paper.test.mjs` (the printed sheets and the phone's words); the sweep's rows `api/test/support/fixtures/work.mjs`.

### Admin portal

- `src/pages/HowWeWork.jsx`, `src/routes/work.jsx` (lazy). The address holds what is open: `?recipe=`, `?own=`, `?own=new`, `?tab=stations` (with `&station=` one's own page), and `?name=` for Pepper's links.
- `src/components/work/`: `WorkList.jsx`, `WorkEditor.jsx` (the draft, Save, Undo, someone else's save), `StepList.jsx` (parts and steps, dragged), `StepPanel.jsx` (one step's or part's boxes), `Clock.jsx`, `Stations.jsx`, `StationPage.jsx` (written), `StationFacts.jsx` (read, on the phone too), `DraftMany.jsx` (`?tab=draft`: many recipes drafted in one go), `paper.js` (the printed sheets), `photo.js`, `parts.jsx`, `workWords.js` (what the page says, tested without a browser).
- The phone: `src/pages/mobile/MobileHowWeWork.jsx` (the same query keys as the office page), `src/components/work/phone/`: `PhoneProcess.jsx` (all the steps), `Follow.jsx` (one at a time), `useStepSaves.js` (the stopwatch, and how a time or a photo is saved), `SaveBar.jsx`. Its tile is in `src/mobile/registry.js`, its address in `shared/phonePath.js`.
- Help: `src/pages/help/how-we-work.jsx`. Docs: `src/pages/docs/how-we-work.jsx`.

## Mistakes to avoid

- **Don't read or write `work_processes` outside `workSvc.js`.** Publishing goes in behind it (step 5 of the plan): a reader of its own would show drafts to the kitchen.
- **Don't turn a time nobody knows into 0.** `null` is "nobody knows"; 0 is "takes none". A sum with a `null` in it says "at least" (`timeSays()`), and a route refuses a step that leaves a time out. Pepper is told to leave a time out when nobody said it; a card then says "not known".
- **Don't name a recipe's line in a step.** A save of a recipe makes its lines anew, with new ids. `takes` holds `i:<item>` or `r:<prep recipe>`, and an item merged into another is read as what it became (`itemMerges.js`).
- **Don't put an amount, a cost or an allergen in a step.** Those are the recipe's and the item's, and a copy drifts.
- **Don't say "of which" about hands.** Parts made side by side can take more hands than the clock says: eight minutes of hands in a dish that is ready in six. Say "with".
- **Number steps through all parts.** The page, the clock, what is missing and Pepper count the same way (`stepNo()`); Pepper's `change_process` takes the numbers as they were before its first change.
- **Don't let the stations steer a kitchen.** They are names for the book. Where tickets go is the kitchen flow's alone (plan, section 5); a station gets tied to a screen only through a venue's map (step 10).
- **Compare drafts with `sameValue()`.** jsonb gives an object's keys back in another order, so comparing JSON text calls an untouched process changed.
- **A whole-list save sends the version the list on screen was made from**, never the newest one the page has read since: the stations page sent the newest, so a list typed before a colleague's save went over it unseen. `Stations.jsx` keeps it in `from`, and says so when the server's list changes under a draft.
- **Half a time is a time.** "10 days" passes through "10" (ten minutes) while it is typed. A box that stops being a time puts back what was there (`TimeBox`).
- **A wait nobody mentioned is 0 only when the kind of work says so** (`startingWait()`): frying, resting and cooling always take some. Pepper leaving out both the kind and the wait means nobody knows.
- **Say a total in words** ("36 min 10 sec", `timeWords()`): 36:10 was read as hours. 0:10 stays in the boxes and the rows.
- **A start after a step with no time isn't known** (`sure` on a bar of `clockOf()`), however exact the sum looks.
- **A card of Pepper's says everything Confirm does**: which part a step goes to, what goes in, the kind, each with what it was. Two steps put after the same one stay in the order they were said (`behind` in `changePlan()`).
- **A change inside a call refuses what it has no place for** (`TAKES` in `ai/tools/work.js`): `calledWith()` sees only the fields of the whole call, so a station said along with a move would be dropped and called done.
- **A new process is opened again under its own id after its first save**: what was typed meanwhile goes along (`carried`).
- **Each side of the page scrolls by itself.** A sticky panel beside 60 steps put its last buttons out of reach.
- **Close the page before forgetting its query** when a process is deleted: refetching it first asks the API for something that is gone.
- **A new field of a step is refused until every writer sends it.** The body is strict both ways: a step without `picture` is a 400, so that nobody's picture goes by being forgotten. Besides the body it goes in `freshDoc()` (a doc kept before it), the page's new step, Pepper's `stepFrom()` and its card's stamp, the fixture and `lantern-street.mjs`.
- **A picture already on a step or a station's page may stay when its file has left Media** (`ownPictures()`). Cropping one there gives its row a new address, and a save of the steps would else be refused over a picture nobody touched.
- **An amount is shown only where it can mean one step.** The recipe has one amount for an ingredient; two steps that take it would each show all of it.
- **The stopwatch and a photo on its way belong to the page, not to the step on screen**: the fish fries while the bun is cut, and an upload takes seconds. Both keep which step of what they are about (`about`), and the time is worked out from when it began, so a phone that slept is still right.
- **One field of one step is saved on the newest process, never on the one that was on screen** (`saveField()`): with the version from when the photo was taken, the person's own time, saved while it uploaded, refused it. Only when that very field was changed since is the person asked.
- **A variation shows its head's steps, so it shows its head's draft mark too**: `draft` on a row, in `here` and in `loadWork()`. Never read `status` or `work.status` for it: both say only what the variation has of its own.
- **The stations' version says which have a page** (`listVersion()`): a list, or Pepper's card, made before a colleague wrote one would take the station and the page away unseen.
- **Opened from the phone's page, the way back is the phone's own Back** (`state.here`, `leaveTo()`): a Back of the page's own that adds to the history goes in circles with it.
- **What goes into Media for a step is added for `recipes`**: Recipes Manage alone may upload there and nowhere else, and `pictureUrl()` looks for the same file in the scope it is given.
- **Taking a station away takes its page.** The card and the page say so, and Pepper's Undo writes the page back on the new row.
- **A time or a figure Pepper drafts is held to the method by code, never by the prompt alone** (`toDraft()`). A time counts only when the words it was read from are in the method and say that time; a figure in a step that the method doesn't have is pointed at, and that draft isn't ticked until someone has looked. Both are lost once it is saved: the page is where they are seen.
- **Read free text both ways wrong before trusting it** (`workSaid.js`): the first version dropped "1/2 hour", "2½ mins" and "1h30", so the page said a method had no times when it had, and let "75 degrees" pass because the method had 75 g of butter. A time is held to the method's times and a temperature to its temperatures, and every new case goes in the table.
- **A wait Pepper speaks of that the method doesn't time is not known** (`null`), also where the kind of work starts at none: "leave it overnight" was saved as no wait at all.
- **Many recipes are many requests, a few at a time**: one that fails takes none of the others with it. A busy model (a 503 without the code `no_ai`) is that one's alone; the allowance, a permission or Pepper off stops the queue, and what is left stays on the list. A save with no answer or a 5xx keeps the draft, and a `stale` one is read back first: it may be our own.
