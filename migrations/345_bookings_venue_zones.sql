-- 345_bookings_venue_zones.sql
--
-- BK2 (outstanding 170). A venue's time zone is stored as Postgres names it,
-- so the database (AT TIME ZONE) and the code (Intl) read the same clock:
-- 'europe/london' becomes 'Europe/London'. A zone Postgres does not know
-- becomes UTC. The routes check new values with venueZone() from now on.

-- A venue's zone is written as Postgres names it; one it does not know becomes UTC.
UPDATE venues v
   SET timezone = COALESCE(
         (SELECT n.name FROM pg_timezone_names n
           WHERE lower(n.name) = lower(btrim(v.timezone))
           ORDER BY n.name LIMIT 1),
         'UTC')
 WHERE v.timezone IS NULL
    OR v.timezone NOT IN (SELECT name FROM pg_timezone_names);
