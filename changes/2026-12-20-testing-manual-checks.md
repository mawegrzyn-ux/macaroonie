# Testing: manual checks, recorded with their evidence

- The Testing page has a **Manual checks** tab for platform admins: every check a person does by
  hand (the hub printer trial, the two parked till and hub trials, the Android hub's trials, ordering
  on real phones, report timings, the simulator's acceptance runs, the Office and Player apps on a
  real phone, a browser check of a change, and the live Pepper, smart report and forecast notes
  checks), each with its status, its last result as a word, when and by whom, and what it tested.
- A check shows what it proves, where it is written up, the tool and command it runs, the evidence
  it needs and its steps, and how many merges on main touched its areas since its last run, with
  their titles, commits and days ("3 changes since last run"). The count comes from the
  server's own copy of the code; no GitHub key is needed.
- **Record a run**: the result (passed, failed, partly passed, could not run), what was tested (the
  commit the server runs is filled in, or an app or hub version), where, notes, and up to 10 photos,
  screenshots, PDFs, JSON or text files of 10 MB each, with Take a photo on a tablet or phone. Each
  file is checked by what it holds: a web page or an SVG is refused whatever it is named.
- **Correct** your own run at once; **Delete** always asks first; another platform admin's run
  asks you to confirm, naming who recorded it. A correction made on a page loaded before someone
  else's correction is not saved: the panel opens again on the run as it is now, with who changed
  it and when. Evidence is kept privately and opened only by platform admins signed in in person.
  Runs are kept 13 months.
- A camera photo arrives named for its check (`hub-printer-trial photo 1.jpg`), text saved as
  UTF-16 on Windows is kept, a lost connection says to check the runs before saving again, and a
  failed refresh keeps the page and any open panel, with Try again.
- Changes since the last run are counted within a minute of a save or a deploy, by the server's job,
  never by the save; a run tested on a pull request's branch head doesn't count its own merge; a
  file moved out of an area, and a migration named for one, count for it; a failed count is tried
  again after 10 minutes.
- The Tests tab counts the manual checks as their own group, and each links to its page.
- Migration 376 (manual check runs and their changes since the last run; it also lets the server
  list the commit that brought the manual checks again, in case it was tried before the migration).
