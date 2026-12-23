-- 396_pepper_picture_limits.sql
--
-- Pictures from image makers as a setting per group, and in the usage record
-- (23 Dec 2026; Pepper outstanding item 131).
--
--   ai_settings.pictures_per_person  how many pictures one person may ask for
--                                    in 10 minutes (was PICTURES_PER_PERSON, 10)
--   ai_settings.pictures_per_day     how many the whole group may ask for in a
--                                    day (was PICTURES_PER_GROUP_DAY, 100)
--
--   ai_usage.pictures                pictures the makers made in the month. They
--                                    are kept under a channel of their own,
--                                    'pictures', so their units show what they
--                                    cost but never use up the chat allowance:
--                                    the group's own key pays the maker.

ALTER TABLE ai_settings
  ADD COLUMN IF NOT EXISTS pictures_per_person integer NOT NULL DEFAULT 10
    CHECK (pictures_per_person BETWEEN 1 AND 100),
  ADD COLUMN IF NOT EXISTS pictures_per_day integer NOT NULL DEFAULT 100
    CHECK (pictures_per_day BETWEEN 1 AND 1000);

ALTER TABLE ai_usage
  ADD COLUMN IF NOT EXISTS pictures integer NOT NULL DEFAULT 0;

ALTER TABLE ai_usage DROP CONSTRAINT IF EXISTS ai_usage_channel_check;
ALTER TABLE ai_usage ADD CONSTRAINT ai_usage_channel_check
  CHECK (channel IN ('staff_chat', 'guest_chat', 'staff_mcp', 'guest_mcp', 'pictures'));
