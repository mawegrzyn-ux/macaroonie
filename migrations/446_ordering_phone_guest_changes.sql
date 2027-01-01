-- 446_ordering_phone_guest_changes.sql
--
-- A guest changes their phone order from the link, before they pay
-- (docs/TEXT_MESSAGES.md 6, 1 Jan 2027).
--
--   ordering_settings.phone_guest_may  what they may change at the venue: none to begin with
--   orders.guest_change  { n, what, from_pence }: how many times the guest changed it, what, and
--                        what it cost as staff took it. NULL: never

ALTER TABLE ordering_settings ADD COLUMN IF NOT EXISTS phone_guest_may text[] NOT NULL DEFAULT '{}'
  CHECK (phone_guest_may <@ ARRAY['dishes', 'time', 'address', 'notes']::text[]);
ALTER TABLE orders ADD COLUMN IF NOT EXISTS guest_change jsonb;
