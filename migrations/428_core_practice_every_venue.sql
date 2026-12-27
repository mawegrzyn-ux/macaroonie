-- 428: a practice copy for every venue, not one a group (docs/PRACTICE_LOCATION.md 7).
SET LOCAL lock_timeout = '4s';
ALTER TABLE practice_venues DROP CONSTRAINT practice_venues_pkey;
ALTER TABLE practice_venues DROP CONSTRAINT practice_venues_venue_id_key;
ALTER TABLE practice_venues ADD PRIMARY KEY (venue_id);
CREATE INDEX practice_venues_tenant ON practice_venues (tenant_id);
-- One copy of a venue.
CREATE UNIQUE INDEX practice_venues_copied_from ON practice_venues (copied_from);
-- The PIN every practice copy of the group takes, shown to whoever plays there.
-- Not a secret: it opens nothing but practice tills.
ALTER TABLE practice_venues ADD COLUMN pin text;
-- Who switched on the device that stands here, in a live restaurant for practice.
ALTER TABLE scene_links ADD COLUMN taken_by text;
