# Clear test bookings keeps real bookings, and the test tools keep away from live data

- Test data page: **Clear bookings** is now **Clear test bookings**. It deletes only the bookings made by Generate dummy bookings. Guests' bookings, bookings staff made and walk-ins are never touched, even in the dates you chose, and a test booking paid by card is kept. Before it deletes, it says how many it will delete and how many it keeps and why; afterwards it says the same of what it did.
- Test bookings made before this change are not marked, so Clear leaves them too: delete them one at a time with Delete booking.
- For developers: the API tests, the browser check harness and the fake-clock runner refuse a database whose name doesn't start with `macaroonie_test`, a database role that is a superuser, and a checkout that is deployed on the server. The harness and the Play Store pictures' API now listen on the computer itself only.
- The test platform's design is written (`docs/TESTING.md`): a Testing page for platform admins comes next. A separate test box, a nightly backup of live, the GitHub write key's prerequisites and a lock timeout for migrations are listed for later.
- Migration 370 (`bookings.is_generated`, set by Generate dummy bookings).
