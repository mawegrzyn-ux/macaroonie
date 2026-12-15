-- 350: An icon per Local info capture (15 Dec 2026).
--
-- local_info_sources.icon: the key of the icon the person picked for a
-- capture (CAPTURE_ICONS in shared/localInfo.js: 'music', 'sport',
-- 'roadworks', ...). Everything the capture finds shows that icon on the
-- calendar, the day window, the list, the dashboard widget and Today's week.
-- NULL draws the kind's own icon (KIND_DEFAULT_ICON). A weather capture has
-- none: a weather day is drawn by its condition.
--
-- The API checks the key against the list; the CHECKs are the backstop (a
-- short lower-case word, and never on a weather capture), so adding an icon
-- to the list needs no migration.

ALTER TABLE local_info_sources ADD COLUMN IF NOT EXISTS icon text;

ALTER TABLE local_info_sources DROP CONSTRAINT IF EXISTS local_info_sources_icon_check;
ALTER TABLE local_info_sources ADD CONSTRAINT local_info_sources_icon_check
  CHECK (icon IS NULL OR (icon ~ '^[a-z]{1,30}$' AND kind <> 'weather'));
