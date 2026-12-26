-- 418: a person's Stock level at each of their venues (docs/VENUE_ACCESS.md 5).
-- Empty: as their role. Never more than the role gives: the lower of the two holds.
ALTER TABLE user_venues ADD COLUMN stock_level text
  CHECK (stock_level IN ('view', 'use', 'manage'));
COMMENT ON COLUMN user_venues.stock_level IS 'The most this person has on Stock at this venue; empty = what their role gives.';
