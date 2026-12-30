-- 441_screens_signage.sql
--
-- Menu screens become digital signage (docs/SIGNAGE.md, 30 Dec 2026): five steps in one.
-- What people read is renamed; tables, addresses and the permission's key stay.

-- 1. A picture or a video on a screen without designing a board: a board that holds
-- just that (kind 'media'), left out of the list of boards. And what a playlist shows
-- while none of its boards is on.
ALTER TABLE screen_designs ADD COLUMN kind text NOT NULL DEFAULT 'board' CHECK (kind IN ('board', 'media'));
ALTER TABLE screen_playlists ADD COLUMN fallback_design_id uuid REFERENCES screen_designs(id) ON DELETE SET NULL;

-- 2. Where a screen hangs (Counter, Window, or a word of theirs), and a message over
-- everything on a venue's screens: a row for each venue it is sent to. `places`: only
-- the screens there (null: all of them). ends_at null: until someone takes it off.
ALTER TABLE screens ADD COLUMN place text CHECK (length(place) BETWEEN 1 AND 40);
CREATE TABLE screen_messages (
  id          uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id   uuid        NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  venue_id    uuid        NOT NULL REFERENCES venues(id) ON DELETE CASCADE,
  words       text        NOT NULL CHECK (length(words) BETWEEN 1 AND 200),
  look        text        NOT NULL DEFAULT 'strip' CHECK (look IN ('strip', 'full')),
  urgent      boolean     NOT NULL DEFAULT false,
  places      text[],
  created_by  text,
  created_at  timestamptz NOT NULL DEFAULT now(),
  ends_at     timestamptz,
  ended_at    timestamptz,
  ended_by    text
);
CREATE INDEX screen_messages_venue ON screen_messages (venue_id, created_at DESC);
CREATE INDEX screen_messages_tenant ON screen_messages (tenant_id);
ALTER TABLE screen_messages ENABLE ROW LEVEL SECURITY;
ALTER TABLE screen_messages FORCE ROW LEVEL SECURITY;
CREATE POLICY screen_messages_tenant ON screen_messages
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid OR current_setting('app.bypass_rls', true) = 'on');
SELECT venue_policy('screen_messages', 'venue');
SELECT practice_policy('screen_messages');

-- 4. A board or a playlist is the group's (no venue) or one venue's own. A playlist of
-- the group's can hold the venue's turn: there each venue's own playlists marked
-- in_turn show, and nothing where a venue has none.
ALTER TABLE screen_designs ADD COLUMN venue_id uuid REFERENCES venues(id) ON DELETE CASCADE;
ALTER TABLE screen_playlists
  ADD COLUMN venue_id uuid REFERENCES venues(id) ON DELETE CASCADE,
  ADD COLUMN in_turn  boolean NOT NULL DEFAULT false,
  ADD CONSTRAINT screen_playlists_in_turn CHECK (NOT in_turn OR venue_id IS NOT NULL);
ALTER TABLE screen_playlist_items
  ALTER COLUMN design_id DROP NOT NULL,
  ADD COLUMN venue_turn boolean NOT NULL DEFAULT false,
  ADD CONSTRAINT screen_playlist_items_shows CHECK ((design_id IS NOT NULL) <> venue_turn);
CREATE INDEX screen_designs_venue ON screen_designs (venue_id) WHERE venue_id IS NOT NULL;
CREATE INDEX screen_playlists_venue ON screen_playlists (venue_id) WHERE venue_id IS NOT NULL;

-- They were the whole group's ('shared', migration 416). Now someone limited to certain
-- venues changes their venue's own, and sees the group's (docs/VENUE_ACCESS.md).
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['screen_designs', 'screen_playlists', 'screen_playlist_items'] LOOP
    EXECUTE format('DROP POLICY IF EXISTS venue_limit ON %I', t);
    EXECUTE format('DROP POLICY IF EXISTS venue_limit_delete ON %I', t);
  END LOOP;
END $$;
SELECT venue_policy('screen_designs', 'every');
SELECT venue_policy('screen_playlists', 'every');
SELECT venue_policy('screen_playlist_items', 'parent', 'playlist_id', 'screen_playlists');
SELECT practice_policy('screen_designs');
SELECT practice_policy('screen_playlists');
SELECT practice_policy('screen_playlist_items', 'playlist_id', 'screen_playlists');

-- 5. What was shown: how long each screen showed each board each day, as the screen
-- counted it. `run`: the count it comes from (a device starts a new one when it is
-- linked), so an answer that got lost and is sent again is not added twice.
CREATE TABLE screen_plays (
  id          uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id   uuid        NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  venue_id    uuid        NOT NULL REFERENCES venues(id) ON DELETE CASCADE,
  screen_id   uuid        NOT NULL REFERENCES screens(id) ON DELETE CASCADE,
  run         text        NOT NULL CHECK (length(run) BETWEEN 8 AND 40),
  day         date        NOT NULL,
  design_id   uuid        NOT NULL,
  name        text        NOT NULL,
  seconds     integer     NOT NULL DEFAULT 0 CHECK (seconds BETWEEN 0 AND 90000),
  times       integer     NOT NULL DEFAULT 0 CHECK (times >= 0),
  updated_at  timestamptz NOT NULL DEFAULT now(),
  UNIQUE (screen_id, run, day, design_id)
);
CREATE INDEX screen_plays_day ON screen_plays (tenant_id, day);
ALTER TABLE screen_plays ENABLE ROW LEVEL SECURITY;
ALTER TABLE screen_plays FORCE ROW LEVEL SECURITY;
CREATE POLICY screen_plays_tenant ON screen_plays
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid OR current_setting('app.bypass_rls', true) = 'on');
SELECT venue_policy('screen_plays', 'venue');
SELECT practice_policy('screen_plays');

-- The names in the menus groups have saved (as 403): only where the link still has one
-- the standard menu gave it. A second run changes nothing.
UPDATE nav_items n
   SET label = v.now_named, updated_at = now()
  FROM (VALUES
    ('/screens', 'Screens', 'Digital signage'),
    ('/screens', 'Menu screens', 'Digital signage'),
    ('/screens/boards', 'Screen board designer', 'Signage boards'),
    ('/screens/playlists', 'Screen playlists', 'Signage playlists'),
    ('/screens/walls', 'Screen walls', 'Signage walls')
  ) AS v(route, was, now_named)
 WHERE n.kind = 'link' AND n.route = v.route AND n.label = v.was;
