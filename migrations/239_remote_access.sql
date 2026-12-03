-- 239_remote_access.sql
--
-- Remote access (3 Dec 2026): see and control the screen of a venue's
-- Android tablets (the Macaroonie app) and Windows PCs (the Macaroonie Remote
-- program) from Store tech > Remote access. docs in Docs.jsx > Store tech >
-- Remote access; the rules in shared/remote.js.
--
--   remote_agents    a device that can be reached: linked by the code it
--                    shows, like tills (secret_hash = sha256 of the secret
--                    the device keeps; NULL once the device disconnected
--                    itself). consent: 'ask' = the person at the device
--                    allows each session; 'unattended' = sessions start
--                    without asking (the device still shows who is
--                    connected). connected / conn_id / last_seen_at: whether
--                    its live link is open (conn_id, so a link that closes
--                    after a newer one opened doesn't mark it offline).
--   remote_pairings  a code a device shows until it is linked (global until
--                    then, like pos_pairings; the code is unique across
--                    every link code table, services/linkCodes.js).
--   remote_sessions  every session, for the record: who connected, to what,
--                    when it was allowed, when and why it ended. seen_at is
--                    written while the viewer is connected, so a session
--                    whose API process died is closed by the minute sweep.
--
-- Module remote_access (group pos): View sees the devices and the sessions,
-- Use connects to them, Manage links, renames, removes and decides whether
-- they ask first. Owners and admins manage by default; nobody else.

CREATE TABLE IF NOT EXISTS remote_agents (
  id            uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id     uuid        NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  venue_id      uuid        NOT NULL REFERENCES venues(id) ON DELETE CASCADE,
  name          text        NOT NULL CHECK (length(name) BETWEEN 1 AND 60),
  platform      text        NOT NULL CHECK (platform IN ('android', 'windows')),
  consent       text        NOT NULL DEFAULT 'ask' CHECK (consent IN ('ask', 'unattended')),
  secret_hash   text,
  info          jsonb       NOT NULL DEFAULT '{}'::jsonb,
  connected     boolean     NOT NULL DEFAULT false,
  conn_id       uuid,
  last_seen_at  timestamptz,
  created_at    timestamptz NOT NULL DEFAULT now(),
  created_by    text,
  removed_at    timestamptz
);
CREATE INDEX IF NOT EXISTS remote_agents_venue ON remote_agents (tenant_id, venue_id);

ALTER TABLE remote_agents ENABLE ROW LEVEL SECURITY;
ALTER TABLE remote_agents FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation ON remote_agents;
CREATE POLICY tenant_isolation ON remote_agents
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid
         OR current_setting('app.bypass_rls', true) = 'on');

CREATE TABLE IF NOT EXISTS remote_pairings (
  id           uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  code_hash    text        NOT NULL UNIQUE,
  secret_hash  text        NOT NULL,
  platform     text        NOT NULL CHECK (platform IN ('android', 'windows')),
  device_info  jsonb       NOT NULL DEFAULT '{}'::jsonb,
  created_at   timestamptz NOT NULL DEFAULT now(),
  expires_at   timestamptz NOT NULL,
  claimed_at   timestamptz,
  agent_id     uuid        REFERENCES remote_agents(id) ON DELETE CASCADE,
  tenant_id    uuid        REFERENCES tenants(id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS remote_pairings_expires ON remote_pairings (expires_at);

ALTER TABLE remote_pairings ENABLE ROW LEVEL SECURITY;
ALTER TABLE remote_pairings FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation ON remote_pairings;
CREATE POLICY tenant_isolation ON remote_pairings
  USING (tenant_id IS NULL
         OR tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid
         OR current_setting('app.bypass_rls', true) = 'on');

CREATE TABLE IF NOT EXISTS remote_sessions (
  id               uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id        uuid        NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  venue_id         uuid        NOT NULL REFERENCES venues(id) ON DELETE CASCADE,
  agent_id         uuid        NOT NULL REFERENCES remote_agents(id) ON DELETE CASCADE,
  started_by       text        NOT NULL,
  started_by_name  text,
  view_only        boolean     NOT NULL DEFAULT false,
  asked            boolean     NOT NULL DEFAULT true,
  started_at       timestamptz NOT NULL DEFAULT now(),
  accepted_at      timestamptz,
  seen_at          timestamptz NOT NULL DEFAULT now(),
  ended_at         timestamptz,
  end_reason       text        CHECK (end_reason IN ('viewer', 'device', 'declined', 'no_answer', 'offline', 'lost', 'removed'))
);
CREATE INDEX IF NOT EXISTS remote_sessions_recent ON remote_sessions (tenant_id, venue_id, started_at DESC);
CREATE INDEX IF NOT EXISTS remote_sessions_open ON remote_sessions (agent_id) WHERE ended_at IS NULL;

ALTER TABLE remote_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE remote_sessions FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation ON remote_sessions;
CREATE POLICY tenant_isolation ON remote_sessions
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid
         OR current_setting('app.bypass_rls', true) = 'on');

-- The module, switched on wherever the till is.
INSERT INTO tenant_modules (tenant_id, module_key, is_enabled)
SELECT t.id, 'remote_access', COALESCE(m.is_enabled, true)
  FROM tenants t
  LEFT JOIN tenant_modules m ON m.tenant_id = t.id AND m.module_key = 'pos_setup'
ON CONFLICT DO NOTHING;

-- A Remote access link in every group's Store tech menu, after Device
-- updates, seen by the same roles.
UPDATE nav_items n SET sort_order = n.sort_order + 1
  FROM nav_items r
 WHERE r.route = '/pos/updates' AND n.tenant_id = r.tenant_id
   AND n.parent_id IS NOT DISTINCT FROM r.parent_id
   AND n.sort_order > r.sort_order
   AND NOT EXISTS (SELECT 1 FROM nav_items x WHERE x.tenant_id = r.tenant_id AND x.route = '/pos/remote');

INSERT INTO nav_items (tenant_id, parent_id, kind, label, icon, route, module, sort_order, hidden_role_ids, show_in_launcher)
SELECT n.tenant_id, n.parent_id, 'link', 'Remote access', 'ScreenShare', '/pos/remote', 'remote_access', n.sort_order + 1, n.hidden_role_ids, false
  FROM nav_items n
 WHERE n.route = '/pos/updates'
   AND NOT EXISTS (SELECT 1 FROM nav_items x WHERE x.tenant_id = n.tenant_id AND x.route = '/pos/remote');
