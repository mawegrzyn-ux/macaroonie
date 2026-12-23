# Table bookings: holds take only real places and times, moves keep the gap after

Wave 1 of the Table bookings open items (outstanding 171, 176, 381 and 438).

- Reservations widget: a time sent to the widget's hold or the one-step booking (`/book`, used by AI agents) must be one of your booking times: a closed day, a time outside or between your sittings, or a day past how far ahead guests can book is refused (items 381 and 438). Times free only if others move still book.
- Reservations widget: a table or set of joined tables named in a hold must be this restaurant's, switched on and seat the party, or the guest is told no tables are available for that time.
- Reservations widget: **Time** back from the details step loads the times again, and drops a time whose hold was just refused, so the guest picks from what is free now.
- New booking (office and phone): a hold on joined tables that are another restaurant's, switched off or the wrong size for the party is refused in words that say which, also with Free if others move.
- Free if others move: a moved booking keeps the gap after a booking set in Booking Rules, and joined tables the party doesn't fit are never freed.
- Everywhere: two people changing the same thing at the same moment get "Someone else changed this at the same moment. Please try again." instead of a server error.
