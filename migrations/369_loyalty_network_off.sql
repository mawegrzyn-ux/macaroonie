-- 369_loyalty_network_off.sql
--
-- Cross-group loyalty switched off (the owner, 19 Dec 2026: "Disable cross
-- group loyalty, Future feature, I need scaffolding for it"; outstanding 439).
-- Every join used to write loyalty_identities (the plain sha-256 of the email,
-- one row across Macaroonie) and link the member to it, though no scheme ran
-- and the Privacy policy says guests' details are never combined across
-- restaurants. Every link and identity is removed here, and the schema keeps
-- them off:
--
--   loyalty_members_network_off   CHECK (identity_id IS NULL): nothing links a
--                                 member, in a tenant's transaction or in
--                                 system mode. The step that builds the
--                                 network programme drops it, in a reviewed
--                                 migration, and fills loyaltySvc.js
--                                 linkNetworkIdentity() (a stub that links
--                                 nothing).
--
-- Kept as scaffolding: loyalty_identities (emptied), loyalty_members.identity_id
-- (cleared), the network programme row (off), the group's network feature
-- switch (false).
--   email_hash -> email_hmac   the contract for the future writer: an
--                              HMAC-SHA256 of the email under a platform key,
--                              never the plain sha-256 a group's
--                              loyalty_members.email_hash holds
--   RLS forced, one policy     system mode only (no tenant_id): a tenant's
--                              transaction sees no row and can't write one
--
-- Deploy: the old API runs until the restart after this migration, and its
-- joinMember() still writes an identity whenever it makes or reopens a
-- membership: a join that makes or reopens one (a new email, an erased
-- guest's included, or a closed membership coming back) answers 500 until the
-- restart (rolled back, nothing half written). Joins of active members are
-- not affected.

-- DELETE, never TRUNCATE ... CASCADE: a TRUNCATE of loyalty_identities with
-- CASCADE empties loyalty_members and every table that references it (the
-- ledger, rewards, redemptions, orders, the voucher tables), whatever their
-- ON DELETE action.
UPDATE loyalty_members SET identity_id = NULL WHERE identity_id IS NOT NULL;
DELETE FROM loyalty_identities;

ALTER TABLE loyalty_members DROP CONSTRAINT IF EXISTS loyalty_members_network_off;
ALTER TABLE loyalty_members ADD CONSTRAINT loyalty_members_network_off CHECK (identity_id IS NULL);

-- No consent to the network programme is kept (no route has ever written one).
UPDATE loyalty_members SET consent = consent - 'network' WHERE consent ? 'network';

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM information_schema.columns
              WHERE table_schema = 'public' AND table_name = 'loyalty_identities' AND column_name = 'email_hash') THEN
    ALTER TABLE loyalty_identities RENAME COLUMN email_hash TO email_hmac;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_constraint
              WHERE conrelid = 'loyalty_identities'::regclass AND conname = 'loyalty_identities_email_hash_key') THEN
    ALTER TABLE loyalty_identities RENAME CONSTRAINT loyalty_identities_email_hash_key TO loyalty_identities_email_hmac_key;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_constraint
              WHERE conrelid = 'loyalty_identities'::regclass AND conname = 'loyalty_identities_email_hash_check') THEN
    ALTER TABLE loyalty_identities RENAME CONSTRAINT loyalty_identities_email_hash_check TO loyalty_identities_email_hmac_check;
  END IF;
END $$;

COMMENT ON TABLE loyalty_identities IS 'Cross-group loyalty (switched off, migration 369; outstanding 439): one row per email across Macaroonie, for a future network programme. Empty; nothing writes it. System mode only.';
COMMENT ON COLUMN loyalty_identities.email_hmac IS 'HMAC-SHA256 (hex) of the trimmed, lower-cased email under a platform key. Never a plain sha-256.';
COMMENT ON COLUMN loyalty_members.identity_id IS 'The cross-group link: always NULL while cross-group loyalty is off (CHECK loyalty_members_network_off, migration 369).';

ALTER TABLE loyalty_identities ENABLE ROW LEVEL SECURITY;
ALTER TABLE loyalty_identities FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS system_only ON loyalty_identities;
CREATE POLICY system_only ON loyalty_identities
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');

-- The network programme stays off, and no group takes part.
UPDATE loyalty_programmes SET enabled = false, updated_at = now() WHERE scope = 'network' AND enabled;
UPDATE loyalty_programmes
   SET settings = jsonb_set(settings, '{features,network}', 'false'::jsonb), updated_at = now()
 WHERE scope = 'tenant' AND settings->'features'->>'network' = 'true';
