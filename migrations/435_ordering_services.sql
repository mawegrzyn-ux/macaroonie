-- 435_ordering_services.sql
--
-- What a venue's online ordering offers (29 Dec 2026): collection only,
-- delivery only, or both. Collection could not be switched off before.
--
--   ordering_settings.collection_enabled   guests may pick Collection
--
-- Never neither: is_enabled is the switch for no online orders at all.

ALTER TABLE ordering_settings
  ADD COLUMN IF NOT EXISTS collection_enabled boolean NOT NULL DEFAULT true;

ALTER TABLE ordering_settings DROP CONSTRAINT IF EXISTS ordering_settings_offers_something;
ALTER TABLE ordering_settings
  ADD CONSTRAINT ordering_settings_offers_something CHECK (collection_enabled OR delivery_enabled);
