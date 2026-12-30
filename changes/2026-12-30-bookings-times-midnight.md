# Bookings: a day with a last booking time close to midnight no longer slows the server

- **Fixed:** when the last booking time of a day was less than one step from midnight (23:45 with a time every 15 minutes, 23:30 every 30, 23:00 every hour), anyone looking at that day saw no times, and the server went on working on the answer without end. It slowed everything down and filled the disk.
- Such a day now shows its times, the last one included. Every other day shows the same times as before.
- Migration 442 (`442_bookings_slots_midnight.sql`).
