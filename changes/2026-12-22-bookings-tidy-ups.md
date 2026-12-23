# Table bookings tidy-ups

- The phone's booking sheet shows a deposit's real amount (it showed a hundredth of it), and the Overview's Today tile adds up deposits correctly.
- Test data: dummy bookings are made at the venue's own times, and Clear test bookings takes the dates as the venue's days, as the Timeline shows them.
- Joined tables: the amber box no longer names an ordinary party as under what the joined tables seat; it names a party over their seats.
- The Bookings list: tapping another booking always shows that booking's details in the panel, so a Save can't send the first booking's values to the second.
- The phone's Time and covers editor saves a new time and new covers together, or neither.
- The Schedule page refreshes only its own lists after a save (fewer requests).
- Behind the scenes: tenant checks on more booking queries, an impossible date in the bookings list is refused, the old email sender is removed and old queued email jobs are dropped with a log line instead of failing.
