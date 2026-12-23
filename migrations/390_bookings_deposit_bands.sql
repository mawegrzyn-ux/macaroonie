-- 390_bookings_deposit_bands.sql
--
-- Bookings wave 4, part 1 (23 Dec 2026).
--
-- [bookings.holds-test-live] A booking hold keeps whether its deposit's
-- PaymentIntent was made with live or test Stripe keys, as payments and
-- voucher_sales do (migration 332): cancelling or settling it after the
-- keys moved between test and live is then refused in words
-- (otherModeWords()), not left to fail at Stripe.
--
-- [bookings.deposit-bands] A deposit by party size bands and by sitting:
-- deposit_rules.bands, a list checked top to bottom, the first that fits
-- the party (and the booking's time, when it names times) wins, else the
-- rule's own amount (shared/deposits.js depositPlan()). Each band:
--   { min_covers, max_covers (null = no top), from_time, until_time
--     ('HH:MM' or null), type: 'none' | 'fixed' | 'per_cover', amount }
-- Saved whole with the rule (POST /api/venues/:id/deposit-rules).

ALTER TABLE booking_holds ADD COLUMN IF NOT EXISTS stripe_livemode boolean;

ALTER TABLE deposit_rules ADD COLUMN IF NOT EXISTS bands jsonb NOT NULL DEFAULT '[]'::jsonb;
ALTER TABLE deposit_rules DROP CONSTRAINT IF EXISTS deposit_rules_bands_list;
ALTER TABLE deposit_rules ADD CONSTRAINT deposit_rules_bands_list CHECK (jsonb_typeof(bands) = 'array');

-- With bands the rule's own amount is for everyone no band fits, and may be
-- left empty (they pay nothing): a deposit venue needs an amount or a band.
ALTER TABLE deposit_rules DROP CONSTRAINT IF EXISTS deposit_rules_amount_check;
ALTER TABLE deposit_rules ADD CONSTRAINT deposit_rules_amount_check CHECK (
  (deposit_amount IS NULL OR deposit_amount > 0)
  AND (
    requires_deposit = false
    OR (deposit_type IS NOT NULL AND deposit_amount IS NOT NULL)
    OR jsonb_array_length(bands) > 0
  )
);
