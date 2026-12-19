# A task change on Home says to try again when part of the list couldn't load

- Assign, Snooze, Skip and Mark done on a Home task, and Pepper's task tools, used to answer "That task isn't on the list for this day" when part of the day's list had failed to load (Home's amber "Couldn't load ..." note), though the task was there. They now say part of the list couldn't be loaded and to try again; "not on the list" means only that.
- The test fixtures assign the fridge check on the same day as the list they read and try again when part of the list fails to load, so the API tests no longer fail when the test database is short of connections.
- No migration.
