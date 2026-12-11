-- Bookings: a booking with no email stores NULL (BK1 S1, 10 Dec 2026).
-- Staff, phone and Pepper bookings may have no email: the API stores NULL and
-- nothing is sent. The stand-in addresses the staff path used to put on such
-- bookings (the hold's, a walk-in's, the test widget's) go from existing rows.
-- Customers never got stand-ins (the upsert and the import skipped them), and
-- anonymised '@deleted.local' emails stay.
ALTER TABLE bookings      ALTER COLUMN guest_email DROP NOT NULL;
ALTER TABLE booking_holds ALTER COLUMN guest_email DROP NOT NULL;
UPDATE bookings      SET guest_email = NULL
 WHERE lower(btrim(guest_email)) IN ('tbc@placeholder.com', 'walkin@walkin.com', 'tbc@example.com') OR btrim(guest_email) = '';
UPDATE booking_holds SET guest_email = NULL
 WHERE lower(btrim(guest_email)) IN ('tbc@placeholder.com', 'walkin@walkin.com', 'tbc@example.com') OR btrim(guest_email) = '';
