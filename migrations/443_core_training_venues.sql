-- 443: a venue for training (docs/PRACTICE_LOCATION.md 9): an ordinary venue
-- whose figures aren't in a report or a total of every venue unless it is
-- picked. app.venues_left_out names the venues one transaction is not to see;
-- they are hidden the way practice locations are, by the same policies.
SET LOCAL lock_timeout = '4s';

ALTER TABLE venues ADD COLUMN is_training boolean NOT NULL DEFAULT false;

CREATE OR REPLACE FUNCTION practice_hidden() RETURNS uuid[] LANGUAGE sql STABLE PARALLEL SAFE AS
$$ SELECT COALESCE(array_agg(venue_id), '{}') || COALESCE(NULLIF(current_setting('app.venues_left_out', true), '')::uuid[], '{}') FROM practice_venues $$;
CREATE OR REPLACE FUNCTION practice_word() RETURNS text LANGUAGE sql STABLE PARALLEL SAFE AS
$$ SELECT CASE WHEN current_setting('app.practice_venue', true) = 'both' THEN 'both'
               WHEN practice_here() IS NOT NULL OR COALESCE(current_setting('app.venues_left_out', true), '') <> '' OR EXISTS (SELECT 1 FROM practice_venues) THEN 'split' ELSE 'none' END $$;
