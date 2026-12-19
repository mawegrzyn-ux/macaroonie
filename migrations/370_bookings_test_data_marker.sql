-- 370_bookings_test_data_marker.sql
--
-- Clear bookings on the Test data page (api/src/routes/testData.js) removes
-- only the bookings the test data generator made. The generator sets
-- is_generated; every other way a booking is made (the widget, the office,
-- Pepper, the phone, a deposit) leaves it false. Clear also skips a
-- generated booking that has a payments row: each one is a Stripe
-- PaymentIntent, and money taken is never removed by a test tool.
--
-- Bookings made before this migration stay unmarked and are no longer
-- cleared by the page. Pre-production: no backfill.

ALTER TABLE bookings ADD COLUMN IF NOT EXISTS is_generated boolean NOT NULL DEFAULT false;

CREATE INDEX IF NOT EXISTS bookings_generated ON bookings (venue_id, starts_at) WHERE is_generated;
