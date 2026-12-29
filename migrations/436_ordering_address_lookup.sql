-- 436_ordering_address_lookup.sql
--
-- A guest picks their delivery address from a list (29 Dec 2026;
-- docs/claude/areas/ordering.md, services/addressLookup.js). The list is Ideal
-- Postcodes', on the group's own key: each postcode that has addresses costs
-- the group one of its credits. No address is kept here: only the one on an order.
--
--   address_lookup_settings  the group's key (sealed; key_hint its last four
--                            characters), the most lookups in a day over all
--                            its venues, and what the service last refused the
--                            key for (problem: 'key' | 'credit' | 'limit')
--   address_lookup_days      lookups paid for each day (the UK's date)

CREATE TABLE IF NOT EXISTS address_lookup_settings (
  tenant_id   uuid        PRIMARY KEY REFERENCES tenants(id) ON DELETE CASCADE,
  api_key     text        NOT NULL,
  key_hint    text,
  daily_limit int         NOT NULL DEFAULT 50 CHECK (daily_limit BETWEEN 1 AND 2000),
  problem     text        CHECK (problem IN ('key', 'credit', 'limit')),
  problem_at  timestamptz,
  updated_by  text,
  updated_at  timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS address_lookup_days (
  tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  day       date NOT NULL,
  lookups   int  NOT NULL DEFAULT 0,
  PRIMARY KEY (tenant_id, day)
);

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['address_lookup_settings', 'address_lookup_days'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format('DROP POLICY IF EXISTS tenant_isolation ON %I', t);
    EXECUTE format($p$CREATE POLICY tenant_isolation ON %I USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid OR current_setting('app.bypass_rls', true) = 'on')$p$, t);
  END LOOP;
END $$;
SELECT venue_policy('address_lookup_settings', 'shared');
-- address_lookup_days: 'group' in api/src/config/venueTables.js (the whole group's count): no policy of its own.
