-- 444_texts_sending_and_bookings.sql
--
-- Text messages, steps 1 and 2 (docs/TEXT_MESSAGES.md, 31 Dec 2026): the group's
-- texting account, every text with its state, and the two booking texts.
--
--   text_settings        the group's account with its provider (auth_token sealed,
--                        services/vault.js SEALED), the sender's name, the most
--                        texts in a day over all its venues, what one costs as
--                        the group typed it. hook_token: the random part of the
--                        address the provider reports to; a report is proved by
--                        its signature. problem: what the provider last refused
--   text_venue_settings  which booking texts a venue sends, when and in what
--                        words (NULL: the standard ones, shared/texts.js)
--   text_messages        one row a text, written before it is sent. once_key: the
--                        same text is never written twice (in a venue: a practice
--                        location's never stand in a real one's way). parts: how many texts
--                        it is charged as. sent_day (the UK's date): the day it
--                        counts for, set as it leaves. The number and words go
--                        after 90 days or when the guest is erased; the link is
--                        sealed until the text has gone, then dropped
--   text_links           the short links in texts: only the token's hash, and the
--                        number it was sent to as text_stops keeps one (the
--                        booking's own may be put right later)
--   text_stops           numbers that get no texts: a keyed hash and the last
--                        three digits, so it outlives the guest's erasure
--   bookings             confirm_asked_at (a text asked the guest to confirm),
--                        guest_confirmed_at (they did), time_set_at (when the
--                        booking got the time it has). A new start clears the
--                        first two, whatever changes it

INSERT INTO tenant_modules (tenant_id, module_key, is_enabled)
SELECT t.id, 'texts', true FROM tenants t
ON CONFLICT DO NOTHING;

-- A role of a group's own takes the level it has on Guest emails: the page is the same kind of work.
UPDATE tenant_roles
   SET permissions = permissions || jsonb_build_object('texts', COALESCE(permissions->>'email_templates', 'none'))
 WHERE NOT is_builtin AND NOT (permissions ? 'texts');

CREATE TABLE IF NOT EXISTS text_settings (
  tenant_id     uuid          PRIMARY KEY REFERENCES tenants(id) ON DELETE CASCADE,
  provider      text          NOT NULL DEFAULT 'twilio',
  account_id    text          NOT NULL,
  auth_token    text          NOT NULL,
  sender        text          NOT NULL,
  is_on         boolean       NOT NULL DEFAULT true,
  is_trial      boolean       NOT NULL DEFAULT false,
  daily_limit   int           NOT NULL DEFAULT 100 CHECK (daily_limit BETWEEN 1 AND 5000),
  pence_each    numeric(6,2)  NOT NULL DEFAULT 5 CHECK (pence_each >= 0),
  hook_token    text          NOT NULL UNIQUE,
  problem       text          CHECK (problem IN ('key', 'account', 'sender')),
  problem_at    timestamptz,
  updated_by    text,
  updated_at    timestamptz   NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS text_venue_settings (
  venue_id    uuid        PRIMARY KEY REFERENCES venues(id) ON DELETE CASCADE,
  tenant_id   uuid        NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  made_on     boolean     NOT NULL DEFAULT false,
  made_to     text        NOT NULL DEFAULT 'everyone' CHECK (made_to IN ('everyone', 'no_email')),
  made_words  text,
  day_on      boolean     NOT NULL DEFAULT false,
  day_at      time        NOT NULL DEFAULT '10:00',
  day_words   text,
  updated_by  text,
  updated_at  timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS text_messages (
  id           uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id    uuid        NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  venue_id     uuid        NOT NULL REFERENCES venues(id) ON DELETE CASCADE,
  kind         text        NOT NULL CHECK (kind IN ('test', 'booking_made', 'booking_day')),
  once_key     text        NOT NULL,
  booking_id   uuid        REFERENCES bookings(id) ON DELETE SET NULL,
  for_start    timestamptz,
  to_phone     text,
  to_key       text,
  body         text,
  link_secret  text,
  parts        int         NOT NULL DEFAULT 1,
  status       text        NOT NULL DEFAULT 'queued'
                           CHECK (status IN ('queued', 'sending', 'sent', 'delivered', 'failed', 'skipped', 'unsure')),
  reason       text,
  provider     text,
  provider_id  text,
  tries        int         NOT NULL DEFAULT 0,
  next_try_at  timestamptz,
  claimed_at   timestamptz,
  sent_day     date,
  sent_at      timestamptz,
  created_at   timestamptz NOT NULL DEFAULT now(),
  UNIQUE (venue_id, once_key)
);
CREATE INDEX IF NOT EXISTS text_messages_newest  ON text_messages (tenant_id, created_at DESC, id);
CREATE INDEX IF NOT EXISTS text_messages_waiting ON text_messages (created_at) WHERE status IN ('queued', 'sending');
CREATE INDEX IF NOT EXISTS text_messages_day     ON text_messages (tenant_id, sent_day) WHERE sent_day IS NOT NULL;
CREATE INDEX IF NOT EXISTS text_messages_number  ON text_messages (tenant_id, to_key) WHERE to_key IS NOT NULL;
CREATE INDEX IF NOT EXISTS text_messages_booking ON text_messages (booking_id) WHERE booking_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS text_links (
  token_hash  text        PRIMARY KEY,
  tenant_id   uuid        NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  venue_id    uuid        NOT NULL REFERENCES venues(id) ON DELETE CASCADE,
  booking_id  uuid        NOT NULL REFERENCES bookings(id) ON DELETE CASCADE,
  phone_hash  text        NOT NULL,
  ends        text        NOT NULL,
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS text_links_booking ON text_links (booking_id);

CREATE TABLE IF NOT EXISTS text_stops (
  id          uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id   uuid        NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  phone_hash  text        NOT NULL,
  ends        text        NOT NULL,
  by_guest    boolean     NOT NULL DEFAULT false,
  created_at  timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, phone_hash)
);

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['text_settings', 'text_venue_settings', 'text_messages', 'text_links', 'text_stops'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format($p$CREATE POLICY tenant_isolation ON %I
      USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid
             OR current_setting('app.bypass_rls', true) = 'on')$p$, t);
  END LOOP;
END $$;
SELECT venue_policy('text_settings', 'shared');
SELECT venue_policy('text_venue_settings', 'venue');
SELECT venue_policy('text_messages', 'venue');
SELECT venue_policy('text_links', 'venue');
-- text_stops: 'group' in api/src/config/venueTables.js: a guest's no is the whole group's.
SELECT practice_policy('text_venue_settings');
SELECT practice_policy('text_messages');
SELECT practice_policy('text_links');

ALTER TABLE bookings ADD COLUMN IF NOT EXISTS confirm_asked_at   timestamptz;
ALTER TABLE bookings ADD COLUMN IF NOT EXISTS guest_confirmed_at timestamptz;
ALTER TABLE bookings ADD COLUMN IF NOT EXISTS time_set_at        timestamptz;
UPDATE bookings SET time_set_at = created_at WHERE time_set_at IS NULL;
ALTER TABLE bookings ALTER COLUMN time_set_at SET DEFAULT now();
ALTER TABLE bookings ALTER COLUMN time_set_at SET NOT NULL;

CREATE OR REPLACE FUNCTION bookings_new_start() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  NEW.confirm_asked_at := NULL;
  NEW.guest_confirmed_at := NULL;
  NEW.time_set_at := now();
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS bookings_new_start ON bookings;
CREATE TRIGGER bookings_new_start BEFORE UPDATE OF starts_at ON bookings
  FOR EACH ROW WHEN (NEW.starts_at IS DISTINCT FROM OLD.starts_at) EXECUTE FUNCTION bookings_new_start();

-- The page in the menus groups already have: after Emails.
WITH anchors AS (
  SELECT DISTINCT ON (n.tenant_id) n.tenant_id, n.parent_id, n.sort_order, n.hidden_role_ids
    FROM nav_items n WHERE n.route = '/email-templates' ORDER BY n.tenant_id, n.sort_order
), bumped AS (
  UPDATE nav_items n SET sort_order = n.sort_order + 1 FROM anchors a
   WHERE n.tenant_id = a.tenant_id AND n.parent_id IS NOT DISTINCT FROM a.parent_id AND n.sort_order > a.sort_order
     AND NOT EXISTS (SELECT 1 FROM nav_items x WHERE x.tenant_id = a.tenant_id AND x.route = '/texts')
  RETURNING 1
)
INSERT INTO nav_items (tenant_id, parent_id, kind, label, icon, route, module, sort_order, hidden_role_ids)
SELECT a.tenant_id, a.parent_id, 'link', 'Texts', 'MessageSquareText', '/texts', 'texts', a.sort_order + 1, a.hidden_role_ids
  FROM anchors a
 WHERE NOT EXISTS (SELECT 1 FROM nav_items x WHERE x.tenant_id = a.tenant_id AND x.route = '/texts');
