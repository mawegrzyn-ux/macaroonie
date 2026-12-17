-- 356_till_kds_colours.sql
--
-- The venue's own kitchen screen colours go (KDS designer plan wave 1, step
-- T2; 17 Dec 2026): since migration 355 the ticket colours are part of a
-- kitchen screen design (kds_designs.look), which a screen picks
-- (pos_devices.settings kds_design_id) or takes as the group's default.
-- pos_settings.kds_colours came from migration 207. Nothing is copied into a
-- design: the project is pre-production. Runs again safely.

ALTER TABLE pos_settings DROP COLUMN IF EXISTS kds_colours;
