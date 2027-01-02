-- Reminders (docs/CHAT_FIRST.md C3; the gap list's later.remind-me): "remind me
-- at five to ring the gas man". A person's own words and a moment, once or
-- repeating. They are told on their own phone or computer (push_devices), on
-- Home and in the bar above every page. A reminder only tells the person: it
-- never changes anything.
--
-- Private: only the person who set it reads or changes it (user_sub). It is
-- not on Home's task list (worked out as the group's owner and recorded per
-- venue), not in reports, and a manager of Pepper sees only that one was set.
--
-- The rules are in shared/reminders.js; the routes /api/reminders
-- (api/src/routes/reminders.js); the minute job api/src/jobs/reminders.js.
--
--   at         the moment it is next due
--   timezone   the clock it was set by (a venue's): shown, edited and repeated in it
--   repeat     null, or a timing of shared/reports/schedule.js, its time with it
--              ({"every":"week","days":[1],"time":"09:00"})
--   sent_at    when it went off; null while it waits
--   next_at    the moment after this one, only for a repeating one that has gone
--              off and was not ticked: when it comes, that one goes off instead
--   reached    how many of the person's devices the notice got to
--   done_at    ticked off (kept 30 days); removed_at deleted (kept a day, for Undo)
--   before     the row as it was before the person's last change: one step back
--   version    counts every change and every going off; a step back names it
--
-- No venue on the row: a person's own things are class `group` in
-- api/src/config/venueTables.js, so no venue_policy() and no practice_policy().

CREATE TABLE IF NOT EXISTS reminders (
  id          uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id   uuid        NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  user_sub    text        NOT NULL,
  words       text        NOT NULL CHECK (char_length(words) BETWEEN 1 AND 200),
  at          timestamptz NOT NULL,
  timezone    text        NOT NULL,
  repeat      jsonb,
  next_at     timestamptz,
  sent_at     timestamptz,
  reached     integer,
  done_at     timestamptz,
  removed_at  timestamptz,
  before      jsonb,
  version     integer     NOT NULL DEFAULT 1,
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now(),
  CHECK (next_at IS NULL OR (repeat IS NOT NULL AND sent_at IS NOT NULL))
);
CREATE INDEX IF NOT EXISTS reminders_person ON reminders (tenant_id, user_sub, at) WHERE done_at IS NULL AND removed_at IS NULL;
-- What the minute job looks for, in every group.
CREATE INDEX IF NOT EXISTS reminders_waiting ON reminders (at) WHERE sent_at IS NULL AND done_at IS NULL AND removed_at IS NULL;
CREATE INDEX IF NOT EXISTS reminders_next ON reminders (next_at) WHERE next_at IS NOT NULL AND done_at IS NULL AND removed_at IS NULL;

ALTER TABLE reminders ENABLE ROW LEVEL SECURITY;
ALTER TABLE reminders FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation ON reminders;
CREATE POLICY tenant_isolation ON reminders
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid OR current_setting('app.bypass_rls', true) = 'on');

-- A browser whose notices are on and that is a shared device (migration 280):
-- task notices still come to it, a person's own reminders don't. Cleared when
-- the device stops being shared.
ALTER TABLE push_devices ADD COLUMN IF NOT EXISTS shared_device_id uuid REFERENCES shared_devices(id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS push_devices_shared ON push_devices (shared_device_id) WHERE shared_device_id IS NOT NULL;
