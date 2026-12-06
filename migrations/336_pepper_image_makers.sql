-- 336_pepper_image_makers.sql
--
-- Pepper makes pictures with an image maker (5 Dec 2026). A platform admin
-- adds a group's own key for each image maker it may use (ChatGPT from
-- OpenAI, Gemini from Google, Grok from xAI: IMAGE_MAKERS in
-- shared/imageMakers.js); the group pays the maker for its pictures. A
-- picture made is saved to the group's Media library in a category of its
-- own and logged here.
--
--   ai_image_keys: one row per group and maker. api_key is sealed
--     (services/vault.js, SEALED) and never sent back; key_hint is its last
--     four characters for the Platform page. model is the maker's model the
--     group uses (empty: the maker's default). enabled switches a key off
--     without removing it; is_default picks the maker Pepper uses when the
--     person doesn't name one (one per group).
--   ai_images: each picture asked for: who, which maker and model, the
--     instructions it was given, the shape, the Media library item it made
--     (null once the item is deleted, or when it failed), how long it took,
--     and the maker's refusal or error when it failed.

CREATE TABLE IF NOT EXISTS ai_image_keys (
  id          uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id   uuid        NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  provider    text        NOT NULL CHECK (provider IN ('openai', 'gemini', 'grok')),
  api_key     text        NOT NULL,
  key_hint    text,
  model       text,
  enabled     boolean     NOT NULL DEFAULT true,
  is_default  boolean     NOT NULL DEFAULT false,
  updated_by  text,
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, provider)
);
CREATE UNIQUE INDEX IF NOT EXISTS ai_image_keys_one_default ON ai_image_keys (tenant_id) WHERE is_default;

CREATE TABLE IF NOT EXISTS ai_images (
  id             uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id      uuid        NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  user_sub       text,
  user_email     text,
  provider       text        NOT NULL,
  model          text        NOT NULL,
  prompt         text        NOT NULL,
  shape          text        NOT NULL DEFAULT 'square',
  media_item_id  uuid        REFERENCES media_items(id) ON DELETE SET NULL,
  ok             boolean     NOT NULL DEFAULT false,
  error          text,
  ms             integer,
  created_at     timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS ai_images_month ON ai_images (tenant_id, created_at);

-- ── Row-level security, forced (migration 176) ──────────────────────────────
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['ai_image_keys', 'ai_images'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format('DROP POLICY IF EXISTS tenant_isolation ON %I', t);
    EXECUTE format($p$CREATE POLICY tenant_isolation ON %I USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid OR current_setting('app.bypass_rls', true) = 'on')$p$, t);
  END LOOP;
END $$;
