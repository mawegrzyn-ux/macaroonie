-- 430_scene_levels.sql
--
-- Floor plans with levels (28 Dec 2026, docs/RESTAURANT_SCENE.md 12): every plan
-- saved so far, and those kept from before, turned from format 1 into format 2.
-- All of it goes on one level, the ground floor: each room, wall, thing and named
-- view says its level, rooms and walls have an id, a wall is one line of two
-- points (all that was ever drawn of a longer one), and the places where people
-- stand are [x, y, level]. checkPlan() (shared/scene/plan.js) takes nothing else.
-- A thing of a kind that means something new now (stairs, a lift, a window...) and was
-- drawn as a plain box stays one.
-- A plan keeps its version: what is on it hasn't changed.

CREATE FUNCTION pg_temp.scene_ided(list jsonb, stem text) RETURNS jsonb LANGUAGE sql AS $$
  SELECT COALESCE(jsonb_agg(e || jsonb_build_object('level', 'ground', 'id',
           CASE WHEN jsonb_typeof(e->'id') = 'string' AND length(e->>'id') BETWEEN 1 AND 80 AND first THEN e->>'id' ELSE stem || '-old-' || n END) ORDER BY n), '[]'::jsonb)
    FROM (SELECT e, n, row_number() OVER (PARTITION BY e->>'id' ORDER BY n) = 1 AS first
            FROM jsonb_array_elements(CASE WHEN jsonb_typeof(list) = 'array' THEN list ELSE '[]'::jsonb END) WITH ORDINALITY AS t(e, n)) s
$$;
CREATE FUNCTION pg_temp.scene_levelled(list jsonb) RETURNS jsonb LANGUAGE sql AS $$
  SELECT COALESCE(jsonb_agg(e || '{"level":"ground"}'::jsonb || CASE WHEN e->>'kind' IN ('stairs', 'escalator', 'lift', 'void', 'doorway', 'window', 'hatch', 'roundColumn') THEN '{"kind":"box"}'::jsonb ELSE '{}'::jsonb END ORDER BY n), '[]'::jsonb)
    FROM jsonb_array_elements(CASE WHEN jsonb_typeof(list) = 'array' THEN list ELSE '[]'::jsonb END) WITH ORDINALITY AS t(e, n)
$$;
CREATE FUNCTION pg_temp.scene_spot(p jsonb) RETURNS jsonb LANGUAGE sql AS $$
  SELECT jsonb_build_array(p->0, p->1, 'ground')
$$;
CREATE FUNCTION pg_temp.scene_two(p jsonb) RETURNS jsonb LANGUAGE sql AS $$
  SELECT (p - 'high') || jsonb_build_object(
    'format', 2,
    'levels', jsonb_build_array(jsonb_build_object('id', 'ground', 'name', 'Ground floor', 'up', 0, 'high', CASE WHEN jsonb_typeof(p->'high') = 'number' THEN round((p->>'high')::numeric * 1000) ELSE 3000 END)),
    'rooms', pg_temp.scene_ided(p->'rooms', 'room'),
    'walls', (SELECT COALESCE(jsonb_agg(w || jsonb_build_object('line', jsonb_build_array(w->'line'->0, w->'line'->1)) ORDER BY n), '[]'::jsonb)
                FROM jsonb_array_elements(pg_temp.scene_ided(p->'walls', 'wall')) WITH ORDINALITY AS t(w, n)),
    'items', pg_temp.scene_levelled(p->'items'),
    'looks', pg_temp.scene_levelled(p->'looks'),
    'spots', CASE WHEN jsonb_typeof(p->'spots') = 'object' THEN p->'spots'
      || CASE WHEN jsonb_typeof(p->'spots'->'door') = 'array' THEN jsonb_build_object('door', pg_temp.scene_spot(p->'spots'->'door')) ELSE '{}'::jsonb END
      || CASE WHEN jsonb_typeof(p->'spots'->'collect') = 'array' THEN jsonb_build_object('collect', pg_temp.scene_spot(p->'spots'->'collect')) ELSE '{}'::jsonb END
      || CASE WHEN jsonb_typeof(p->'spots'->'wait') = 'array' THEN jsonb_build_object('wait', (SELECT COALESCE(jsonb_agg(pg_temp.scene_spot(w) ORDER BY n), '[]'::jsonb) FROM jsonb_array_elements(p->'spots'->'wait') WITH ORDINALITY AS t(w, n))) ELSE '{}'::jsonb END
      ELSE '{"auto":true}'::jsonb END)
$$;

UPDATE scene_plans SET plan = pg_temp.scene_two(plan) WHERE plan->>'format' = '1';
UPDATE scene_plan_versions SET plan = pg_temp.scene_two(plan) WHERE plan->>'format' = '1';
