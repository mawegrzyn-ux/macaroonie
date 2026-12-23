-- 395_bookings_email_log_skipped.sql
--
-- Bookings wave 5 (outstanding 182 and 185, 23 Dec 2026): the booking email
-- sender (api/src/jobs/emailWorker.js) no longer sends a confirmation or a
-- change email for a booking that has started, or whose guest has arrived
-- or is seated, and records each such job in email_log as status 'skipped'
-- with the reason code in error ('booking_started'), so Sent emails says why
-- no email went. The status check gains 'skipped'.

ALTER TABLE email_log DROP CONSTRAINT IF EXISTS email_log_status_check;
ALTER TABLE email_log ADD CONSTRAINT email_log_status_check
  CHECK (status IN ('queued', 'sent', 'failed', 'bounced', 'skipped'));
