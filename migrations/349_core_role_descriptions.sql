-- ============================================================
-- 349_core_role_descriptions.sql
-- A role description on Access roles (15 Dec 2026).
--
-- tenant_roles.role_description: what the role does day to day, written
-- like a job description, as rich text. Pepper reads it to suggest pages to
-- the people in the role (the team suggestions, migration 283). It sits
-- beside the short plain `description` line, which stays.
--
-- Stored as TipTap's JSON (a ProseMirror document), never as HTML: the API
-- rebuilds it from the allow-list with cleanRichText()
-- (shared/emailRichText.js, the one rich text sanitiser) before saving, and
-- an empty one is NULL. The API refuses more than 6000 characters of words
-- or 30000 characters of stored JSON; the CHECK is the backstop (jsonb's
-- text form adds a space after each colon and comma).
-- ============================================================

ALTER TABLE tenant_roles ADD COLUMN IF NOT EXISTS role_description jsonb;

ALTER TABLE tenant_roles DROP CONSTRAINT IF EXISTS tenant_roles_role_description_check;
ALTER TABLE tenant_roles ADD CONSTRAINT tenant_roles_role_description_check
  CHECK (role_description IS NULL
         OR (jsonb_typeof(role_description) = 'object' AND length(role_description::text) <= 40000));
