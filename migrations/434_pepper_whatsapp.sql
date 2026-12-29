-- 434_pepper_whatsapp.sql
--
-- WhatsApp for guests, steps 1a and 1b (docs/WHATSAPP.md, 29 Dec 2026): a
-- group's own WhatsApp number, connected straight to Meta, answered by the
-- booking assistant of the website chat.
--
--   guest_chats        the module: View reads the chats, Use may also stop the
--                      assistant on a number, Manage connects numbers
--   whatsapp_numbers   a number: Meta's ids for it, its venue (none: the whole
--                      group's), whether it is answered, its monthly limit. The
--                      access key and the Meta app's secret are sealed
--                      (services/vault.js SEALED). hook_token is the random part
--                      of the address Meta calls; the proof that a call is
--                      Meta's is its signature, made with the app's secret
--   whatsapp_chats     one per guest and number. wa_user_id is WhatsApp's id for
--                      the person at this business and the key when there is one:
--                      a phone number can be missing or change hands
--   whatsapp_messages  every message both ways. wa_message_id (Meta's) is unique,
--                      so a message Meta sends again is stored once
--
-- ai_conversations.whatsapp_chat_id: the assistant's side of a chat, deleted with it.

ALTER TABLE ai_usage         DROP CONSTRAINT IF EXISTS ai_usage_channel_check;
ALTER TABLE ai_usage         ADD  CONSTRAINT ai_usage_channel_check
  CHECK (channel IN ('staff_chat', 'guest_chat', 'staff_mcp', 'guest_mcp', 'pictures', 'guest_whatsapp'));
ALTER TABLE ai_conversations DROP CONSTRAINT IF EXISTS ai_conversations_channel_check;
ALTER TABLE ai_conversations ADD  CONSTRAINT ai_conversations_channel_check
  CHECK (channel IN ('staff_chat', 'guest_chat', 'guest_whatsapp'));
ALTER TABLE ai_actions       DROP CONSTRAINT IF EXISTS ai_actions_channel_check;
ALTER TABLE ai_actions       ADD  CONSTRAINT ai_actions_channel_check
  CHECK (channel IN ('staff_chat', 'guest_chat', 'staff_mcp', 'guest_mcp', 'guest_whatsapp'));

INSERT INTO tenant_modules (tenant_id, module_key, is_enabled)
SELECT t.id, 'guest_chats', true FROM tenants t
ON CONFLICT DO NOTHING;

-- A role of a group's own takes the level it has on Customers (the chats show
-- guests' names and numbers), never more than Use: connecting a number is an owner's or admin's.
UPDATE tenant_roles
   SET permissions = permissions || jsonb_build_object('guest_chats',
         CASE WHEN permissions->>'customers' = 'manage' THEN 'use'
              WHEN permissions->>'customers' IN ('view', 'use') THEN 'view' ELSE 'none' END)
 WHERE NOT is_builtin AND NOT (permissions ? 'guest_chats');

CREATE TABLE IF NOT EXISTS whatsapp_numbers (
  id                uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id         uuid        NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  venue_id          uuid        REFERENCES venues(id) ON DELETE CASCADE,
  phone_number_id   text        NOT NULL UNIQUE,
  display_phone     text        NOT NULL,
  contact_phone     text        NOT NULL,
  privacy_url       text,
  access_token      text,
  app_secret        text,
  hook_token        text        NOT NULL UNIQUE,
  verify_word       text        NOT NULL,
  is_on             boolean     NOT NULL DEFAULT false,
  monthly_messages  int         NOT NULL DEFAULT 2000 CHECK (monthly_messages BETWEEN 1 AND 100000),
  connected_at      timestamptz,
  last_in_at        timestamptz,
  last_error        text,
  last_error_at     timestamptz,
  created_at        timestamptz NOT NULL DEFAULT now(),
  updated_at        timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS whatsapp_numbers_tenant ON whatsapp_numbers (tenant_id);

CREATE TABLE IF NOT EXISTS whatsapp_chats (
  id               uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id        uuid        NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  number_id        uuid        NOT NULL REFERENCES whatsapp_numbers(id) ON DELETE CASCADE,
  venue_id         uuid        REFERENCES venues(id) ON DELETE CASCADE,
  wa_user_id       text,
  phone            text,
  profile_name     text,
  booking_ids      uuid[]      NOT NULL DEFAULT '{}',
  greeted_at       timestamptz,
  needs_person_at  timestamptz,
  last_in_at       timestamptz,
  last_message_at  timestamptz NOT NULL DEFAULT now(),
  busy_until       timestamptz,
  created_at       timestamptz NOT NULL DEFAULT now(),
  CHECK (wa_user_id IS NOT NULL OR phone IS NOT NULL)
);
CREATE UNIQUE INDEX IF NOT EXISTS whatsapp_chats_person ON whatsapp_chats (number_id, wa_user_id) WHERE wa_user_id IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS whatsapp_chats_phone  ON whatsapp_chats (number_id, phone) WHERE wa_user_id IS NULL;
CREATE INDEX IF NOT EXISTS whatsapp_chats_recent ON whatsapp_chats (tenant_id, last_message_at DESC);

CREATE TABLE IF NOT EXISTS whatsapp_messages (
  id             uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id      uuid        NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  chat_id        uuid        NOT NULL REFERENCES whatsapp_chats(id) ON DELETE CASCADE,
  wa_message_id  text        UNIQUE,
  direction      text        NOT NULL CHECK (direction IN ('in', 'out')),
  author         text        NOT NULL CHECK (author IN ('guest', 'assistant', 'fixed')),
  kind           text        NOT NULL,
  body           text        NOT NULL DEFAULT '',
  button         text,
  status         text        NOT NULL DEFAULT 'received'
                             CHECK (status IN ('received', 'sending', 'sent', 'delivered', 'read', 'failed', 'unsure')),
  error          text,
  sent_at        timestamptz NOT NULL,
  created_at     timestamptz NOT NULL DEFAULT now(),
  handled_at     timestamptz,
  tries          int         NOT NULL DEFAULT 0,
  next_try_at    timestamptz
);
CREATE INDEX IF NOT EXISTS whatsapp_messages_chat    ON whatsapp_messages (chat_id, sent_at, created_at);
CREATE INDEX IF NOT EXISTS whatsapp_messages_waiting ON whatsapp_messages (created_at) WHERE direction = 'in' AND handled_at IS NULL;

ALTER TABLE ai_conversations ADD COLUMN IF NOT EXISTS whatsapp_chat_id uuid REFERENCES whatsapp_chats(id) ON DELETE CASCADE;
CREATE INDEX IF NOT EXISTS ai_conversations_whatsapp ON ai_conversations (whatsapp_chat_id) WHERE whatsapp_chat_id IS NOT NULL;

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['whatsapp_numbers', 'whatsapp_chats', 'whatsapp_messages'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format($p$CREATE POLICY tenant_isolation ON %I
      USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid
             OR current_setting('app.bypass_rls', true) = 'on')$p$, t);
  END LOOP;
END $$;
-- Someone limited sees the numbers of their venues and those for every venue. A chat with no venue: not known, so hidden from them.
SELECT venue_policy('whatsapp_numbers', 'every');
SELECT venue_policy('whatsapp_chats', 'unknown');
SELECT venue_policy('whatsapp_messages', 'parent', 'chat_id', 'whatsapp_chats');
SELECT practice_policy('whatsapp_numbers');
SELECT practice_policy('whatsapp_chats');
SELECT practice_policy('whatsapp_messages', 'chat_id', 'whatsapp_chats');

-- The page in the menus groups already have: under Customers' neighbours, after Customers.
WITH anchors AS (
  SELECT DISTINCT ON (n.tenant_id) n.tenant_id, n.parent_id, n.sort_order, n.hidden_role_ids
    FROM nav_items n WHERE n.route = '/customers' ORDER BY n.tenant_id, n.sort_order
), bumped AS (
  UPDATE nav_items n SET sort_order = n.sort_order + 1 FROM anchors a
   WHERE n.tenant_id = a.tenant_id AND n.parent_id IS NOT DISTINCT FROM a.parent_id AND n.sort_order > a.sort_order
     AND NOT EXISTS (SELECT 1 FROM nav_items x WHERE x.tenant_id = a.tenant_id AND x.route = '/guest-chats')
  RETURNING 1
)
INSERT INTO nav_items (tenant_id, parent_id, kind, label, icon, route, module, sort_order, hidden_role_ids)
SELECT a.tenant_id, a.parent_id, 'link', 'Guest chats', 'MessagesSquare', '/guest-chats', 'guest_chats', a.sort_order + 1, a.hidden_role_ids
  FROM anchors a
 WHERE NOT EXISTS (SELECT 1 FROM nav_items x WHERE x.tenant_id = a.tenant_id AND x.route = '/guest-chats');
