-- 363_pepper_decks.sql
--
-- Pepper makes slide decks and one-page handouts in its own chat (task #270,
-- 19 Dec 2026). The model sends structured slides (make_deck,
-- api/src/ai/tools/artifacts.js); the server keeps the checked slides here
-- and writes the HTML from fixed layouts on each GET (shared/pepperDecks.js,
-- api/src/ai/decks.js). No HTML is stored.
--
--   ai_decks: one row per version of a deck. deck_key is the same for every
--     version of one deck (a change is a new version, 10 at most). spec is
--     the normalised slides ({ slides: [...] }), a kept slide copied in.
--     bytes is the length in UTF-8 of the call's input as written, which the
--     chat's history carries on every later request: a chat's decks add up
--     to 160 KB at most. The owner is the chat's (ai_conversations.user_sub),
--     so a deck goes with its chat: deleted with it, kept as long as it is.

CREATE TABLE IF NOT EXISTS ai_decks (
  id               uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id        uuid        NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  conversation_id  uuid        NOT NULL REFERENCES ai_conversations(id) ON DELETE CASCADE,
  deck_key         uuid        NOT NULL,
  version          integer     NOT NULL CHECK (version BETWEEN 1 AND 10),
  title            text        NOT NULL CHECK (char_length(title) BETWEEN 1 AND 120),
  kind             text        NOT NULL CHECK (kind IN ('slides', 'handout')),
  spec             jsonb       NOT NULL,
  bytes            integer     NOT NULL CHECK (bytes > 0),
  created_at       timestamptz NOT NULL DEFAULT now(),
  UNIQUE (deck_key, version)
);
CREATE INDEX IF NOT EXISTS ai_decks_chat ON ai_decks (tenant_id, conversation_id);

-- ── Row-level security, forced (migration 176) ──────────────────────────────
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['ai_decks'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format('DROP POLICY IF EXISTS tenant_isolation ON %I', t);
    EXECUTE format($p$CREATE POLICY tenant_isolation ON %I USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid OR current_setting('app.bypass_rls', true) = 'on')$p$, t);
  END LOOP;
END $$;
