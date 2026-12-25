# Changes to the notes no longer run every test

- A pull request that changes only notes (the documents about the app, not the app) is checked in about 2 minutes. Before, it ran every test, for 18 minutes and about an hour of machine time.
- When a newer version of a pull request arrives, the checks still running on the older version stop.
- Any change to the app itself still runs everything, and the full run on Sundays is as before.
