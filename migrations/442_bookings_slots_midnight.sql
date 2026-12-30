-- 442_bookings_slots_midnight.sql
--
-- get_available_slots() never ended on a day whose last booking time is less
-- than one step from midnight (23:45 every 15 minutes, 23:30 every 30, 23:00
-- every hour, or later). It walked the day by adding minutes to a `time`, and
-- a time of day starts again at 00:00: 23:45 + 15 minutes is 00:00, which is
-- before closes_at, so WHILE v_slot_time <= closes_at was true for ever. One
-- guest looking at such a day left a query that used a whole processor and
-- wrote its rows to disk without end (live, 29 and 30 Dec 2026).
--
-- The body is 368's with one change: the steps are counted before the loop,
-- as numbers, and the time of each is worked out from opens_at. The times it
-- gives are the same as before for every day that ended. A sitting with no
-- step (an override at a venue with no weekly hours) still gives its first
-- time only.
--
-- When replacing get_available_slots() in a later migration, copy THIS body,
-- keep what 368 lists, and never loop on a time of day.
--
-- Same signature and return type as 368, so CREATE OR REPLACE is enough.
-- To put it back: run 368's CREATE OR REPLACE again. No row is changed.

CREATE OR REPLACE FUNCTION get_available_slots(
  p_venue_id           uuid,
  p_date               date,
  p_covers             int     DEFAULT 1,
  p_staff              boolean DEFAULT false,
  p_exclude_booking_id uuid    DEFAULT NULL,
  p_exclude_hold_id    uuid    DEFAULT NULL
)
RETURNS SETOF slot_result
LANGUAGE plpgsql STABLE AS $$
DECLARE
  v_venue           record;
  v_rules           record;
  v_interval        smallint;
  v_is_open         boolean;
  v_sitting         record;
  v_override        record;
  v_override_id     uuid    := NULL;
  v_exception       record;
  v_exc_template    record;
  v_exc_template_id uuid    := NULL;
  v_use_override    boolean := false;
  v_use_exception   boolean := false;
  v_slot_ts         timestamptz;
  v_slot_time       time;
  v_steps           int;
  v_cap_row         record;
  v_max_covers      int;
  v_booked          int;
  v_slot_end        timestamptz;
  v_result          slot_result;
  v_now             timestamptz;
  v_local_today     date;
  v_cutoff_ts       timestamptz;
BEGIN
  SELECT v.* INTO v_venue FROM venues v WHERE v.id = p_venue_id;
  SELECT r.* INTO v_rules FROM booking_rules r WHERE r.venue_id = p_venue_id;

  v_now         := now();
  v_local_today := (now() AT TIME ZONE v_venue.timezone)::date;

  -- (1) The book-ahead window binds guests only.
  IF NOT p_staff AND (
       p_date < (v_local_today + v_rules.book_from_days)
    OR p_date > (v_local_today + v_rules.book_until_days)) THEN
    RETURN;
  END IF;

  SELECT e.* INTO v_exception
    FROM schedule_exceptions e
   WHERE e.venue_id = p_venue_id
     AND p_date BETWEEN e.date_from AND e.date_to
   ORDER BY e.priority DESC, (e.date_to - e.date_from) ASC
   LIMIT 1;

  IF FOUND THEN
    IF v_exception.is_closed THEN
      RETURN;
    END IF;

    SELECT t.* INTO v_exc_template
      FROM exception_day_templates t
     WHERE t.exception_id = v_exception.id
       AND t.day_of_week  = EXTRACT(DOW FROM p_date)::smallint;

    IF FOUND THEN
      IF NOT v_exc_template.is_open THEN
        RETURN;
      END IF;
      v_use_exception   := true;
      v_interval        := v_exc_template.slot_interval_mins;
      v_exc_template_id := v_exc_template.id;
    END IF;
  END IF;

  IF NOT v_use_exception THEN
    SELECT o.* INTO v_override
      FROM schedule_date_overrides o
     WHERE o.venue_id = p_venue_id AND o.override_date = p_date;

    IF FOUND THEN
      v_use_override := true;
      v_override_id  := v_override.id;
      v_is_open      := v_override.is_open;
      v_interval     := COALESCE(v_override.slot_interval_mins,
                         (SELECT slot_interval_mins FROM venue_schedule_templates
                           WHERE venue_id    = p_venue_id
                             AND day_of_week = EXTRACT(DOW FROM p_date)::smallint));
    ELSE
      SELECT t.is_open, t.slot_interval_mins
        INTO v_is_open, v_interval
        FROM venue_schedule_templates t
       WHERE t.venue_id    = p_venue_id
         AND t.day_of_week = EXTRACT(DOW FROM p_date)::smallint;
    END IF;

    IF NOT FOUND OR NOT v_is_open THEN
      RETURN;
    END IF;
  END IF;

  FOR v_sitting IN (
    SELECT id, opens_at, closes_at, default_max_covers, sort_order,
           doors_close_time, 'exception' AS source
      FROM exception_sittings
     WHERE template_id    = v_exc_template_id
       AND v_use_exception = true
    UNION ALL
    SELECT id, opens_at, closes_at, default_max_covers, sort_order,
           doors_close_time, 'override' AS source
      FROM override_sittings
     WHERE override_id   = v_override_id
       AND v_use_override = true
    UNION ALL
    SELECT id, opens_at, closes_at, default_max_covers, sort_order,
           doors_close_time, 'template' AS source
      FROM venue_sittings
     WHERE template_id = (
             SELECT id FROM venue_schedule_templates
              WHERE venue_id    = p_venue_id
                AND day_of_week = EXTRACT(DOW FROM p_date)::smallint
           )
       AND NOT v_use_exception
       AND NOT v_use_override
    ORDER BY sort_order, opens_at
  ) LOOP

    CONTINUE WHEN v_sitting.closes_at < v_sitting.opens_at;

    -- How many steps of v_interval fit from opens_at up to closes_at,
    -- counted as numbers: a time of day starts again at 00:00, so a loop that
    -- adds minutes to it never passes a closes_at near midnight.
    v_steps := COALESCE(floor(
        (LEAST(EXTRACT(EPOCH FROM v_sitting.closes_at), 86399) - EXTRACT(EPOCH FROM v_sitting.opens_at))
        / 60 / CASE WHEN v_interval > 0 THEN v_interval END)::int, 0);

    FOR v_step IN 0 .. v_steps LOOP

      v_slot_time := v_sitting.opens_at + make_interval(mins => COALESCE(v_step * v_interval, 0));

      v_slot_ts  := (p_date + v_slot_time) AT TIME ZONE v_venue.timezone;
      v_slot_end := v_slot_ts + (v_rules.slot_duration_mins || ' minutes')::interval;

      v_cutoff_ts := v_slot_ts - (v_rules.cutoff_before_mins || ' minutes')::interval;
      -- (2) The cutoff binds guests only: staff get every slot of the day.
      IF NOT p_staff AND v_now > v_cutoff_ts THEN
        CONTINUE;
      END IF;

      SELECT sc.max_covers INTO v_cap_row
        FROM (
          SELECT max_covers FROM exception_sitting_slot_caps
           WHERE sitting_id = v_sitting.id AND slot_time = v_slot_time
             AND v_sitting.source = 'exception'
          UNION ALL
          SELECT max_covers FROM sitting_slot_caps
           WHERE sitting_id = v_sitting.id AND slot_time = v_slot_time
             AND v_sitting.source = 'template'
          UNION ALL
          SELECT max_covers FROM override_slot_caps
           WHERE sitting_id = v_sitting.id AND slot_time = v_slot_time
             AND v_sitting.source = 'override'
        ) sc LIMIT 1;

      IF FOUND THEN
        v_max_covers := v_cap_row.max_covers;
      ELSE
        v_max_covers := v_sitting.default_max_covers;
      END IF;

      IF v_max_covers IS NOT NULL AND v_max_covers = 0 THEN
        -- (3) Staff always get the blocked (unavailable) row.
        IF v_venue.zero_cap_display = 'hidden' AND NOT p_staff THEN
          CONTINUE;
        ELSE
          v_result.slot_time           := v_slot_ts;
          v_result.available           := false;
          v_result.available_covers    := 0;
          v_result.reason              := 'unavailable';
          v_result.sitting_closes_at   := v_sitting.closes_at;
          v_result.sitting_doors_close := v_sitting.doors_close_time;
          RETURN NEXT v_result;
          CONTINUE;
        END IF;
      END IF;

      -- Active covers only. Combo bookings are counted once via canonical table_id.
      SELECT COALESCE(SUM(b.covers), 0) INTO v_booked
        FROM bookings b
       WHERE b.venue_id = p_venue_id
         AND booking_is_occupying(b.status)
         AND b.starts_at < v_slot_end
         AND b.ends_at   > v_slot_ts
         -- (4) An edit leaves its own booking out of the count.
         AND b.id IS DISTINCT FROM p_exclude_booking_id;

      SELECT v_booked + COALESCE(SUM(h.covers), 0) INTO v_booked
        FROM booking_holds h
       WHERE h.venue_id = p_venue_id
         AND h.expires_at > now()
         AND h.starts_at  < v_slot_end
         AND h.ends_at    > v_slot_ts
         -- (5) The staff member's own hold is left out of the count.
         AND h.id IS DISTINCT FROM p_exclude_hold_id;

      v_result.slot_time           := v_slot_ts;
      v_result.sitting_closes_at   := v_sitting.closes_at;
      v_result.sitting_doors_close := v_sitting.doors_close_time;

      IF v_max_covers IS NULL THEN
        v_result.available        := true;
        v_result.available_covers := NULL;
        v_result.reason           := 'available';
      ELSIF v_booked >= v_max_covers THEN
        v_result.available        := false;
        v_result.available_covers := 0;
        v_result.reason           := 'full';
      ELSIF (v_max_covers - v_booked) < p_covers THEN
        v_result.available        := false;
        v_result.available_covers := v_max_covers - v_booked;
        v_result.reason           := 'full';
      ELSE
        v_result.available        := true;
        v_result.available_covers := v_max_covers - v_booked;
        v_result.reason           := 'available';
      END IF;

      RETURN NEXT v_result;
    END LOOP;

  END LOOP;

  RETURN;
END;
$$;
