-- 368_bookings_slots_exception_days.sql
--
-- Outstanding 437: get_available_slots() failed on an alternative schedule's
-- open day. On a date inside a schedule exception that isn't closed and has
-- an open day template for the date's weekday (v_use_exception true), the
-- override look-up never runs, so the record v_override is never assigned;
-- the sittings query still read v_override.id in its 'override' branch, and
-- PL/pgSQL raised 'record "v_override" is not assigned yet' (55000). Every
-- widget and staff slots request for such a day (Christmas week hours)
-- answered 500. Migration 015 fixed the same mistake for v_exc_template.
--
-- The body is 346's with one change: the override's id is the uuid
-- v_override_id, NULL unless an override row is found, and the sittings
-- query reads it. The other records (v_venue, v_rules, v_exception,
-- v_exc_template, v_cap_row) are read only after a SELECT INTO that has run
-- (one that finds no row assigns nulls), so none of them can fail this way.
--
-- When replacing get_available_slots() in a later migration, copy THIS body
-- and keep: booking_is_occupying(), v_now := now(), v_local_today from venue
-- TZ, 346's five p_staff / p_exclude_booking_id / p_exclude_hold_id changes,
-- and scalar ids (v_exc_template_id, v_override_id) in the sittings query,
-- never a field of a record that a path may leave unassigned.
--
-- Same signature and return type as 346, so CREATE OR REPLACE is enough.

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

    v_slot_time := v_sitting.opens_at;

    WHILE v_slot_time <= v_sitting.closes_at LOOP

      v_slot_ts  := (p_date + v_slot_time) AT TIME ZONE v_venue.timezone;
      v_slot_end := v_slot_ts + (v_rules.slot_duration_mins || ' minutes')::interval;

      v_cutoff_ts := v_slot_ts - (v_rules.cutoff_before_mins || ' minutes')::interval;
      -- (2) The cutoff binds guests only: staff get every slot of the day.
      IF NOT p_staff AND v_now > v_cutoff_ts THEN
        v_slot_time := v_slot_time + (v_interval || ' minutes')::interval;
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
          v_slot_time := v_slot_time + (v_interval || ' minutes')::interval;
          CONTINUE;
        ELSE
          v_result.slot_time           := v_slot_ts;
          v_result.available           := false;
          v_result.available_covers    := 0;
          v_result.reason              := 'unavailable';
          v_result.sitting_closes_at   := v_sitting.closes_at;
          v_result.sitting_doors_close := v_sitting.doors_close_time;
          RETURN NEXT v_result;
          v_slot_time := v_slot_time + (v_interval || ' minutes')::interval;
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

      v_slot_time := v_slot_time + (v_interval || ' minutes')::interval;
    END LOOP;

  END LOOP;

  RETURN;
END;
$$;
