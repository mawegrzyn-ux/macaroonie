# Bookings: an alternative schedule's open days can be booked again

- A schedule exception that keeps the restaurant open with its own hours (Christmas week hours, say: an alternative schedule with an open day for some weekdays) failed on those days: the reservations widget showed no times and its request failed, and the office and phone New booking, the Timeline's free times and Pepper's availability check could not list the day. They now list the exception's own sittings. The exception's other weekdays, which have no day of their own, keep the weekly hours as before, and closed exceptions and date overrides are unchanged.
- Migration 368 (`get_available_slots()` reads the override's id from a uuid that stays empty unless an override is found; fixes outstanding 437).
