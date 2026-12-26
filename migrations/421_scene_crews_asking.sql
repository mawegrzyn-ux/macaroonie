-- Customers waiting at a till a person has taken in a practice group's live
-- restaurant (docs/RESTAURANT_SCENE.md 6), each with what they want, and for a
-- moment those just served (api/src/services/practiceCrew.js).
ALTER TABLE scene_crews ADD COLUMN asking jsonb NOT NULL DEFAULT '[]' CHECK (jsonb_typeof(asking) = 'array');
