# The Testing page lists every test and check

- Platform admins have a new **Testing** page (sidebar, platform list) with a **Tests** tab:
  every test and check in the code at the commit the server has checked out. It says which
  commit and when the list was made from it; nothing on it has been run.
- The header gives the totals: the automated tests and their files (unit tests and API tests),
  the other pipeline checks, the tools run by hand, the office test tools and the device trials.
- Each suite shows where it runs, what it needs, whether it wipes a database (or where it only
  writes) and, for the office's test tools, who can use it. A suite opens to its files by area
  (with each API file's CI part), and a file to its tests with their lines; a test made in a loop
  is one line, and tests taken out in the last 30 days are listed with the commit they were taken
  out in. Files and whole suites taken out in the last 30 days still open.
- Search finds a test by its name or file, those taken out in the last 30 days too, and opens
  its file with the test marked Found and a way back to the results. The chips filter by area,
  where it runs, what it needs and whether it wipes. Each level has its own link.
- When the server's newer commit could not be listed, the header says so, keeps the last list
  and says when it is tried again; a list that cannot be loaded offers Try again.
- Pull requests: CI's areas job fails when a test file is in no suite, or a step, path or check
  the registry names is gone, and its job summary says how many tests the pull request adds.
- Migration 373 (`test_cases`, `test_list`).
