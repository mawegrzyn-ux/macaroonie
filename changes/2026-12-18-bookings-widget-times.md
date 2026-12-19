# Bookings: times from the website are the restaurant's own clock

- A table held on the website's reservations page is now held for the time the guest picked on the restaurant's own clock, in summer as in winter. Before, the page's time was read as UTC, so in British Summer Time a guest who picked 19:00 was held for 20:00 (and further out for a restaurant in a time zone further from UTC). Bookings made before this change keep the time they were given.
- The same reader takes every booking time sent without a time zone: the website's one-step booking for AI assistants, a guest's change on the manage page, and the office's and Pepper's bookings for a date and time. These were right on the server, and now stay right whatever time zone the computer running Macaroonie is set to. A time sent with its own time zone (as Pepper sends it) is kept as it is.
- Pepper works out its own times on the restaurant's clock the same way: a table a guest holds through Pepper, an online order's new time, a menu's go-live time, closed dates and when a supplier order went. A date that doesn't exist is refused there too.
- A date or time that doesn't exist, such as 30 February or 25:00, is refused: the manage page says "That date or time doesn't exist". Before, a hold or a one-step booking for 30 February was made for 2 March.
- No migration.
