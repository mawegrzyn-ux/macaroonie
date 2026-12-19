# The Testing page lists every test and check

- Platform admins have a new **Testing** page (sidebar, platform list) with a **Tests** tab:
  every test and check in the code at the commit the server has checked out. It says which
  commit and when the list was made from it; nothing on it has been run.
- The header gives the totals: the automated tests and their files (unit tests and API tests),
  the other pipeline checks, the tools run by hand, the office test tools and the device trials.
- Each suite shows where it runs, what it needs and whether it wipes a database. A suite opens to
  its files by area (with each API file's CI part), and a file to its tests with their lines; a
  test made in a loop is one line, and tests taken out in the last 30 days are listed with the
  commit they were taken out in.
- Search finds a test by its name or file, and the chips filter by area, where it runs, what it
  needs and whether it wipes. Each level has its own link.
- Pull requests: CI's areas job fails when a test file is in no suite, and its job summary says
  how many tests the pull request adds.
- Migration 373 (`test_cases`, `test_list`).
