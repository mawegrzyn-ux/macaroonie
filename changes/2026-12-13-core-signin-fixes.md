# Sign-in fixes: live Timeline updates for staff, safer sign-in checks

- The Timeline now updates on its own when someone else makes, changes or cancels a booking, for everyone whose role has Bookings at View or above. It never connected before: every staff member's live-updates connection was refused, and the Timeline only caught up on its once-a-minute check. A person whose role has no Bookings gets no live bookings.
- The Online orders board (office and phone) now updates on its own too when an order comes in or changes, when you pause orders or mark a dish sold out, for everyone whose role has Online orders at View or above, also in a group that doesn't use bookings. Its connection hears orders only, never booking details.
- Someone taken off the team, or moved to a role without Bookings or Online orders, stops getting live updates on a screen they already have open within the hour (everything else stops at once).
- Macaroonie now checks that a sign-in was issued for Macaroonie itself (its audience and issuer), not only that Auth0 signed it.
- Ready for a sign-in address of our own (such as auth.macaroonie.com): once it is set up, sign-ins through it and through the current Auth0 address both work, so nobody is signed out by the switch.
- When the database is slow or unreachable for a moment, the app now asks you to try again (on opening it: Couldn't load your restaurants, with Retry) instead of letting you in with a guessed role or answering as if you were signed out. Nobody is signed out by it.
- Someone invited to a second restaurant group is now linked there with that group's own role; before, the second link failed and they worked on a guessed role.
- Migration 348 (a person's sign-in is unique per group, not across every group).
