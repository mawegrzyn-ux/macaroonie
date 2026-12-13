-- ============================================================
-- 348_core_users_sub_per_tenant.sql
-- One person, several groups (sign-in fixes, 13 Dec 2026).
--
-- A sign-in's sub (users.auth0_user_id) was unique across every group
-- (users_auth0_user_id_idx, migration 036). A person invited to a second
-- group could never be linked there: the link hit that index, the error was
-- swallowed, and they ran on a role guessed from the token. The sub is now
-- unique per group, so each group has its own row and role for the person.
-- Every query that finds a person's row by sub also filters tenant_id
-- (or, like membershipSvc.js, expects a row per group).
-- ============================================================

DROP INDEX IF EXISTS users_auth0_user_id_idx;

CREATE UNIQUE INDEX IF NOT EXISTS users_tenant_auth0_user_id_idx
  ON users (tenant_id, auth0_user_id) WHERE auth0_user_id IS NOT NULL;
