-- 455_work_station_page.sql
--
-- How we work, step 2 (docs/PROCESS_FLOWS.md 4.9): what a station's own page
-- says: what it is for, a picture, its kit, its always and never
-- (stationPage(), shared/work/book.js). A step's picture is in its process's
-- doc, so it needs nothing here.

ALTER TABLE work_stations ADD COLUMN page jsonb NOT NULL DEFAULT '{}' CHECK (jsonb_typeof(page) = 'object');
