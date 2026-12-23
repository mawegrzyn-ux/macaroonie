# Booking emails after staff changes, and the manage page's own look

- A booking made or moved inside the reminder time (for example 24 hours before) gets no reminder any more: the confirmation or the change email has just told the guest. Moved later, past that time, it is reminded as usual (bookings.staff-email-followups, item 179).
- Once a booking has started, or the guest has arrived or is seated, no confirmation or change email goes, whether the change comes from the office, the phone, Pepper or the guest. Sent emails lists each one as Skipped (Not sent: guest is seated). The cancellation email still goes (bookings.staff-email-followups, items 182 and 185).
- The guest's manage page shows the logo and main colour the website shows for the booking's location: its own look where it has one, else the group's, as published (bookings.email-group-look, item 135).
- The booking emails' location fields come from the one rule every guest email uses (ordering item 300).
- Migration 395 (`email_log.status` takes `skipped`).
