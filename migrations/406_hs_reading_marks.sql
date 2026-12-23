-- 406_hs_reading_marks.sql
--
-- Puts right the food safety readings an edit marked wrongly (outstanding 770;
-- the owner's yes, 23 Dec 2026). From 23 Sep to 23 Dec 2026, writing a
-- corrective action or a note on a logged fridge, freezer or hold reading
-- judged it again by comparing text: '12.0' < '8.0', so a fridge at 12 degrees
-- became in range, and a good freezer or hot hold reading out of it.
--
-- Only is_within_range changes, and only where that fault is what the row
-- shows. The mark is the one the text comparison gives and not the one the
-- numbers give, the row has an action or a note (what the edit wrote), and:
--   - the unit has not been changed since the reading was logged, so its limits
--     are the ones it was judged by (logging always compared numbers); or
--   - it is marked in range, is outside the limits, has a corrective action and
--     was logged once. The unit was changed since (moving one in the list
--     counts), but the pages ask for an action only on a reading that is out of
--     range. Logging a check time again carries the old action onto the new
--     reading, so there an action shows nothing.
-- A mark goes from out to in only for a reading strictly inside the limits: a
-- freezer at -14.96 was rightly out of range, and is stored as -15.0.
--
-- The rest is left as it is and counted: readings with an action like those, but
-- logged again (likely the fault); others the fault could explain; and marks
-- that don't fit the limits of today for another reason (limits changed since).
--
-- mark_corrected_at says which rows this changed and when: a food safety record
-- isn't changed without a trace. Taking it back is turning the mark round where
-- it is set. Logging the reading again, or putting its temperature right, clears it.

ALTER TABLE fs_temp_logs   ADD COLUMN IF NOT EXISTS mark_corrected_at timestamptz;
ALTER TABLE fs_hold_checks ADD COLUMN IF NOT EXISTS mark_corrected_at timestamptz;

DO $$
DECLARE
  t record;
  to_out int; to_in int; likely int; unsure int; others int;
BEGIN
  FOR t IN SELECT * FROM (VALUES
    ('fs_temp_logs',   'fs_equipment',     'equipment_id', 'fridge and freezer readings'),
    ('fs_hold_checks', 'fs_hold_stations', 'station_id',   'hold checks')
  ) AS v(logs, units, unit_id, what)
  LOOP
    EXECUTE format($q$
      WITH judged AS (
        SELECT l.id, l.is_within_range AS mark,
               COALESCE(l.temperature_c >= u.min_temp_c, true)
                 AND COALESCE(l.temperature_c <= u.max_temp_c, true) AS by_number,
               COALESCE(l.temperature_c > u.min_temp_c, true)
                 AND COALESCE(l.temperature_c < u.max_temp_c, true) AS well_inside,
               COALESCE(l.temperature_c::text COLLATE "C" >= u.min_temp_c::text COLLATE "C", true)
                 AND COALESCE(l.temperature_c::text COLLATE "C" <= u.max_temp_c::text COLLATE "C", true) AS by_text,
               u.updated_at <= GREATEST(l.recorded_at, l.created_at) AS same_limits,
               l.corrective_action IS NOT NULL OR l.notes IS NOT NULL AS edited,
               btrim(COALESCE(l.corrective_action, '')) <> '' AS acted,
               l.recorded_at = l.created_at AS logged_once
          FROM %1$I l
          JOIN %2$I u ON u.id = l.%3$I AND u.tenant_id = l.tenant_id
      ), wrong AS (
        SELECT id, mark, mark = by_text AS fits, mark AND acted AS likely,
               mark = by_text AND ((same_limits AND edited AND (mark OR well_inside)) OR (mark AND acted AND logged_once)) AS sure
          FROM judged
         WHERE mark <> by_number
      ), fixed AS (
        UPDATE %1$I l
           SET is_within_range = NOT w.mark, mark_corrected_at = now()
          FROM wrong w
         WHERE l.id = w.id AND w.sure
        RETURNING l.is_within_range AS now_in
      )
      SELECT (SELECT count(*) FROM fixed WHERE NOT now_in),
             (SELECT count(*) FROM fixed WHERE now_in),
             (SELECT count(*) FROM wrong WHERE fits AND NOT sure AND likely),
             (SELECT count(*) FROM wrong WHERE fits AND NOT sure AND NOT likely),
             (SELECT count(*) FROM wrong WHERE NOT fits)
    $q$, t.logs, t.units, t.unit_id) INTO to_out, to_in, likely, unsure, others;
    RAISE NOTICE '406 %: % now out of range, % now in range; left as they are: % the fault likely marked, % it may have, % that only differ from the limits of today', t.what, to_out, to_in, likely, unsure, others;
  END LOOP;
END $$;
