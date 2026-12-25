-- Practice groups (docs/RESTAURANT_SCENE.md 8). A platform admin marks a group
-- as one for practice: its emails, report posts and real card payments don't go
-- out (api/src/services/practice.js), and tills, kitchen screens and kiosks can
-- be switched on in the live restaurant's picture there, and only there.
ALTER TABLE tenants ADD COLUMN IF NOT EXISTS is_practice boolean NOT NULL DEFAULT false;

-- A code shown by a device switched on in the picture says where it stands:
-- it links at that venue only, and takes its place there by itself.
ALTER TABLE pos_pairings ADD COLUMN IF NOT EXISTS seat_venue_id uuid REFERENCES venues(id) ON DELETE CASCADE;
ALTER TABLE pos_pairings ADD COLUMN IF NOT EXISTS seat_place text;
