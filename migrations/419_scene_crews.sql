-- Staff and customers that run by themselves in a practice group's live
-- restaurant (docs/RESTAURANT_SCENE.md 7, step 4): whether they do at a venue,
-- how busy it is, when the next customer comes. One row a venue, made when
-- they are first started. busy_until: one beat at a time, whoever's page asks.
CREATE TABLE scene_crews (
  venue_id      uuid        PRIMARY KEY REFERENCES venues(id) ON DELETE CASCADE,
  tenant_id     uuid        NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  running       boolean     NOT NULL DEFAULT false,
  pace          text        NOT NULL DEFAULT 'steady' CHECK (pace IN ('quiet', 'steady', 'busy')),
  next_guest_at timestamptz NOT NULL DEFAULT now(),
  beat_at       timestamptz NOT NULL DEFAULT now(),
  busy_until    timestamptz,
  changed_by    text,
  updated_at    timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX scene_crews_tenant ON scene_crews (tenant_id);
ALTER TABLE scene_crews ENABLE ROW LEVEL SECURITY;
ALTER TABLE scene_crews FORCE ROW LEVEL SECURITY;
CREATE POLICY scene_crews_tenant ON scene_crews
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid OR current_setting('app.bypass_rls', true) = 'on');
SELECT venue_policy('scene_crews', 'venue');
