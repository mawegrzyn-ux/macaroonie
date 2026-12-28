-- 429: a real device used from the live restaurant's picture at a live venue (docs/RESTAURANT_SCENE.md 8):
-- which place on the floor plan it is opened at. Null for every device that stands in the restaurant.
SET LOCAL lock_timeout = '4s';
ALTER TABLE pos_devices ADD COLUMN scene_place text;
-- One of each kind for a place.
CREATE UNIQUE INDEX pos_devices_scene_place ON pos_devices (venue_id, scene_place, kind) WHERE scene_place IS NOT NULL AND revoked_at IS NULL;
