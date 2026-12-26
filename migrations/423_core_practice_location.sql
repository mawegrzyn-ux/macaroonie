-- 423: a practice location in a group (docs/PRACTICE_LOCATION.md): one of its
-- own venues whose rows are not there for anything that hasn't asked for them.
-- Enforced here, in every transaction, system mode too.
--
-- app.practice_venue: nothing (the default) hides practice venues' rows; a
-- practice venue's id shows only its own; 'both' shows everything. Any other
-- id counts as nothing.
SET LOCAL lock_timeout = '4s';

-- One a group. A table of its own and not a mark on venues, whose rows are hidden.
CREATE TABLE practice_venues (
  tenant_id  uuid        PRIMARY KEY REFERENCES tenants(id) ON DELETE CASCADE,
  venue_id   uuid        NOT NULL UNIQUE REFERENCES venues(id) ON DELETE CASCADE,
  copied_from uuid       REFERENCES venues(id) ON DELETE SET NULL,
  copied_at  timestamptz,
  created_by text,
  created_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE practice_venues ENABLE ROW LEVEL SECURITY;
ALTER TABLE practice_venues FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON practice_venues
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid OR current_setting('app.bypass_rls', true) = 'on');
SELECT venue_policy('practice_venues', 'shared');

CREATE FUNCTION practice_here() RETURNS uuid LANGUAGE sql STABLE PARALLEL SAFE AS
$$ SELECT venue_id FROM practice_venues WHERE venue_id::text = current_setting('app.practice_venue', true) $$;
CREATE FUNCTION practice_hidden() RETURNS uuid[] LANGUAGE sql STABLE PARALLEL SAFE AS
$$ SELECT COALESCE(array_agg(venue_id), '{}') FROM practice_venues $$;
-- 'split' when rows have to be told apart. Not for a group with no practice
-- location, which keeps its query plans, nor in 'both'.
CREATE FUNCTION practice_word() RETURNS text LANGUAGE sql STABLE PARALLEL SAFE AS
$$ SELECT CASE WHEN current_setting('app.practice_venue', true) = 'both' THEN 'both'
               WHEN practice_here() IS NOT NULL OR EXISTS (SELECT 1 FROM practice_venues) THEN 'split' ELSE 'none' END $$;

CREATE FUNCTION practice_policy(tbl text, col text DEFAULT 'venue_id', parent text DEFAULT NULL, pk text DEFAULT 'id') RETURNS void LANGUAGE plpgsql AS $$
DECLARE seen text;
BEGIN
  -- A lookup the planner can turn round, not venue_sees(): 120,000 order lines took 12 seconds through that, 0.3 through this.
  IF parent IS NOT NULL THEN seen := format('%1$I.%2$I IS NULL OR EXISTS (SELECT 1 FROM %3$I par WHERE par.%4$I = %1$I.%2$I)', tbl, col, parent, pk);
  ELSE seen := format('CASE WHEN (SELECT practice_here()) IS NULL THEN %1$I IS NULL OR %1$I <> ALL ((SELECT practice_hidden())::uuid[]) ELSE %1$I IS NULL OR %1$I = (SELECT practice_here()) END', col);
  END IF;
  EXECUTE format('CREATE POLICY practice_limit ON %I AS RESTRICTIVE USING ((SELECT practice_word()) <> ''split'' OR %s)', tbl, seen);
END $$;

-- Every table that holds a venue's rows, as venues per person has them (416).
DO $$
DECLARE r record; m text[];
BEGIN
  FOR r IN SELECT p.tablename AS t, p.qual AS q FROM pg_policies p WHERE p.policyname = 'venue_limit' AND p.schemaname = 'public' LOOP
    m := regexp_match(r.q, 'venue_sees\(''(\w+)''::text, ''(\w+)''::text, (\w+)\)');
    IF m IS NOT NULL THEN PERFORM practice_policy(r.t, m[3], m[1], m[2]);
    ELSIF r.t = 'venues' THEN PERFORM practice_policy(r.t, 'id');
    ELSIF EXISTS (SELECT 1 FROM information_schema.columns c WHERE c.table_schema = 'public' AND c.table_name = r.t AND c.column_name = 'venue_id') AND r.t NOT IN ('practice_venues') THEN
      PERFORM practice_policy(r.t, 'venue_id');
    ELSIF r.q LIKE '%from_venue_id%' THEN PERFORM practice_policy(r.t, 'from_venue_id');
    END IF;
  END LOOP;
END $$;

-- A promotion names its venues in a list; none is every venue.
CREATE POLICY practice_limit ON promotions AS RESTRICTIVE USING ((SELECT practice_word()) <> 'split' OR venue_ids = '{}'
  OR CASE WHEN (SELECT practice_here()) IS NULL THEN NOT venue_ids <@ (SELECT practice_hidden()) ELSE (SELECT practice_here()) = ANY (venue_ids) END);

-- What was worked out and kept (a report's run and its print page, a chat) is
-- seen in the world it was made in: stamped by itself, null for the real one.
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['report_runs', 'report_print_links', 'ai_conversations'] LOOP
    EXECUTE format('ALTER TABLE %I ADD COLUMN practice_venue_id uuid DEFAULT practice_here() REFERENCES venues(id) ON DELETE CASCADE', t);
    EXECUTE format('DROP POLICY IF EXISTS practice_limit ON %I', t);
    EXECUTE format('CREATE POLICY practice_limit ON %I AS RESTRICTIVE USING ((SELECT practice_word()) <> ''split'' OR practice_venue_id IS NOT DISTINCT FROM (SELECT practice_here()))', t);
  END LOOP;
  -- Tables whose rows are one of those's: their rule came with venues per person's, or not at all.
  DROP POLICY IF EXISTS practice_limit ON report_files;
  PERFORM practice_policy('report_files', 'run_id', 'report_runs');
END $$;

