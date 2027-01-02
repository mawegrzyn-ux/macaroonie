-- 454_bookings_real_times.sql
--
-- When a booking's guests arrived, sat down and left (docs/PROCESS_FLOWS.md 12.2,
-- step 0, 2 Jan 2027), kept by one trigger from the statuses staff already tap, so
-- it doesn't matter who or what writes the status.
--
--   arrived_at, seated_at, left_at   NULL: nobody marked it, or not at the time
--   planned_mins   how long the table was planned for as they sat down: staff
--                  stretch a booking during service, which would hide the difference
--   times_undone   what a step back cleared, and when: { at, arrived_at, seated_at,
--                  left_at, planned_mins }. Come back within ten minutes, it is as it was
--
-- The rules:
--   * A time is kept only around the booking: from three hours before its start to
--     three hours after its end. A list tidied up the next morning, or a booking
--     typed in afterwards, gives no time rather than a wrong one.
--   * A step back (seated to arrived) clears the later times and keeps the earlier.
--     Any status before arriving, cancelled and no-show included, clears them all.
--   * A status jumped over has no time: seated straight from confirmed has no arrival.
--   * Test data (is_generated) is left alone.
-- Bookings from before this have no times: none can be made up for them.

ALTER TABLE bookings ADD COLUMN IF NOT EXISTS arrived_at   timestamptz;
ALTER TABLE bookings ADD COLUMN IF NOT EXISTS seated_at    timestamptz;
ALTER TABLE bookings ADD COLUMN IF NOT EXISTS left_at      timestamptz;
ALTER TABLE bookings ADD COLUMN IF NOT EXISTS planned_mins int;
ALTER TABLE bookings ADD COLUMN IF NOT EXISTS times_undone jsonb;

CREATE OR REPLACE FUNCTION bookings_real_times() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  steps  constant text[] := ARRAY['arrived', 'seated', 'checked_out'];
  step   int := COALESCE(array_position(steps, NEW.status::text), 0);
  around boolean := now() BETWEEN NEW.starts_at - interval '3 hours' AND NEW.ends_at + interval '3 hours';
  undone jsonb;
BEGIN
  IF NEW.is_generated OR (TG_OP = 'UPDATE' AND NEW.status IS NOT DISTINCT FROM OLD.status) THEN
    RETURN NEW;
  END IF;

  -- A step back: what it clears is kept aside.
  IF (step < 3 AND NEW.left_at IS NOT NULL) OR (step < 2 AND NEW.seated_at IS NOT NULL) OR (step < 1 AND NEW.arrived_at IS NOT NULL) THEN
    NEW.times_undone := COALESCE(CASE WHEN (NEW.times_undone->>'at')::timestamptz > now() - interval '10 minutes' THEN NEW.times_undone END, '{}'::jsonb)
      || jsonb_strip_nulls(jsonb_build_object(
           'at', now(),
           'left_at',      NEW.left_at,
           'seated_at',    CASE WHEN step < 2 THEN NEW.seated_at END,
           'planned_mins', CASE WHEN step < 2 THEN NEW.planned_mins END,
           'arrived_at',   CASE WHEN step < 1 THEN NEW.arrived_at END));
    NEW.left_at := NULL;
    IF step < 2 THEN NEW.seated_at := NULL; NEW.planned_mins := NULL; END IF;
    IF step < 1 THEN NEW.arrived_at := NULL; END IF;
  END IF;

  IF step = 0 THEN RETURN NEW; END IF;

  -- Back where it was within ten minutes: a mis-tap put right, with the first times.
  undone := CASE WHEN (NEW.times_undone->>'at')::timestamptz > now() - interval '10 minutes' THEN NEW.times_undone ELSE '{}'::jsonb END;
  NEW.arrived_at := COALESCE(NEW.arrived_at, (undone->>'arrived_at')::timestamptz);
  IF step >= 2 THEN
    NEW.seated_at    := COALESCE(NEW.seated_at, (undone->>'seated_at')::timestamptz);
    NEW.planned_mins := COALESCE(NEW.planned_mins, (undone->>'planned_mins')::int);
  END IF;
  IF step = 3 THEN NEW.left_at := COALESCE(NEW.left_at, (undone->>'left_at')::timestamptz); END IF;

  IF around THEN
    IF step = 1 THEN NEW.arrived_at := COALESCE(NEW.arrived_at, now()); END IF;
    IF step = 2 AND NEW.seated_at IS NULL THEN
      NEW.seated_at    := now();
      NEW.planned_mins := round(extract(epoch FROM NEW.ends_at - NEW.starts_at) / 60);
    END IF;
    IF step = 3 THEN NEW.left_at := COALESCE(NEW.left_at, now()); END IF;
  END IF;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS trg_bookings_real_times ON bookings;
CREATE TRIGGER trg_bookings_real_times
  BEFORE INSERT OR UPDATE OF status ON bookings
  FOR EACH ROW EXECUTE FUNCTION bookings_real_times();
