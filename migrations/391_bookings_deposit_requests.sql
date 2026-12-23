-- 391_bookings_deposit_requests.sql
--
-- Bookings wave 4, part 2 (23 Dec 2026).
--
-- [bookings.deposit-link] Staff ask for a deposit after a booking is made
-- (any booking, staff bookings too) with a pay-your-deposit link emailed to
-- the guest; an optional pay-by time after which the request is marked
-- expired and flagged on the booking (never cancelled by itself).
--
-- [bookings.card-hold-no-show] A venue can hold the guest's card instead of
-- charging (deposit_rules.collect 'card_hold'): a SetupIntent saves the card
-- at booking (the widget) or from the link, nothing is charged, and staff
-- charge the no-show fee (or a late cancel's) from the booking afterwards,
-- off-session. The guest agrees to the policy words before giving the card.
--
-- deposit_rules:
--   collect              'charge' (take a deposit) | 'card_hold' (hold a card)
--   cancel_charge_hours  card holds: a cancel less than this many hours
--                        before the booking can be charged (NULL = only a
--                        no-show)
--
-- deposit_requests: what a booking asked the guest for, one at a time
-- (cancelled and expired ones are kept as history):
--   kind          'deposit' (paid now) | 'card_hold' (card kept, charged later)
--   source        'link' (staff asked, a link) | 'widget' (a card held at booking)
--   amount_pence  the deposit, or the card hold's fee
--   token_hash    sha256 of the link's token (the link is never stored;
--                 Send again makes a new one). NULL for a widget card hold.
--   status        open | paid | card_held | charging | charged | expired | cancelled
--   pay_by        optional deadline; expired_at when the sweep marked it
--   policy, agreed_at  the words the guest agreed to, and when
--   stripe_*      where the payment or card is (account, test or live mode,
--                 PaymentIntent / SetupIntent, customer, payment method)
--   charge_error  the last no-show charge that failed, in words
--   charge_*      the fee charge under way (status 'charging'): its
--                 idempotency key (one per request and amount, new only
--                 after a definite failure), amount, kind, PaymentIntent
--   email_asked, emailed_at, email_error  whether the link was to be
--                 emailed (else staff copy it), when it went, why it didn't
--
-- payments.kind: 'deposit' | 'no_show' | 'late_cancel' (a fee charged to a
-- held card). At most one fee a booking (payments_one_fee_per_booking, on
-- the new kinds only, so rows already there can't fail it); the staff list
-- reads a booking's newest payment.
--
-- booking_holds.stripe_si_id, card_policy, card_agreed_at, card_currency,
-- card_cancel_hours: a widget hold whose card is being saved (card hold
-- venues), with the terms the guest agreed to, copied to its request.
--
-- bookings.cancelled_at: when it was cancelled (a trigger keeps it, for
-- every path that cancels), for the late cancel charge.

ALTER TABLE deposit_rules
  ADD COLUMN IF NOT EXISTS collect text NOT NULL DEFAULT 'charge',
  ADD COLUMN IF NOT EXISTS cancel_charge_hours int;
ALTER TABLE deposit_rules DROP CONSTRAINT IF EXISTS deposit_rules_collect_check;
ALTER TABLE deposit_rules ADD CONSTRAINT deposit_rules_collect_check CHECK (collect IN ('charge', 'card_hold'));
ALTER TABLE deposit_rules DROP CONSTRAINT IF EXISTS deposit_rules_cancel_hours_check;
ALTER TABLE deposit_rules ADD CONSTRAINT deposit_rules_cancel_hours_check CHECK (cancel_charge_hours IS NULL OR cancel_charge_hours >= 1);

ALTER TABLE payments ADD COLUMN IF NOT EXISTS kind text NOT NULL DEFAULT 'deposit';
ALTER TABLE payments DROP CONSTRAINT IF EXISTS payments_kind_check;
ALTER TABLE payments ADD CONSTRAINT payments_kind_check CHECK (kind IN ('deposit', 'no_show', 'late_cancel'));
CREATE UNIQUE INDEX IF NOT EXISTS payments_one_fee_per_booking
  ON payments (booking_id) WHERE kind IN ('no_show', 'late_cancel');

ALTER TABLE booking_holds
  ADD COLUMN IF NOT EXISTS stripe_si_id   text,
  ADD COLUMN IF NOT EXISTS card_policy    text,
  ADD COLUMN IF NOT EXISTS card_agreed_at timestamptz,
  ADD COLUMN IF NOT EXISTS card_currency  char(3),
  ADD COLUMN IF NOT EXISTS card_cancel_hours int;

ALTER TABLE bookings ADD COLUMN IF NOT EXISTS cancelled_at timestamptz;

CREATE OR REPLACE FUNCTION bookings_cancelled_at() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.status = 'cancelled' AND (TG_OP = 'INSERT' OR OLD.status IS DISTINCT FROM 'cancelled') THEN
    NEW.cancelled_at := now();
  ELSIF NEW.status <> 'cancelled' THEN
    NEW.cancelled_at := NULL;
  END IF;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS trg_bookings_cancelled_at ON bookings;
CREATE TRIGGER trg_bookings_cancelled_at
  BEFORE INSERT OR UPDATE OF status ON bookings
  FOR EACH ROW EXECUTE FUNCTION bookings_cancelled_at();

CREATE TABLE IF NOT EXISTS deposit_requests (
  id                    uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id             uuid        NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  venue_id              uuid        NOT NULL REFERENCES venues(id) ON DELETE CASCADE,
  booking_id            uuid        NOT NULL REFERENCES bookings(id) ON DELETE CASCADE,
  kind                  text        NOT NULL CHECK (kind IN ('deposit', 'card_hold')),
  source                text        NOT NULL DEFAULT 'link' CHECK (source IN ('link', 'widget')),
  amount_pence          int         NOT NULL CHECK (amount_pence > 0),
  currency              char(3)     NOT NULL DEFAULT 'GBP',
  token_hash            text        UNIQUE,
  status                text        NOT NULL DEFAULT 'open'
                                    CHECK (status IN ('open', 'paid', 'card_held', 'charging', 'charged', 'expired', 'cancelled')),
  pay_by                timestamptz,
  expired_at            timestamptz,
  refund_hours_before   int,
  cancel_charge_hours   int,
  policy                text,
  agreed_at             timestamptz,
  stripe_account        text,
  stripe_livemode       boolean,
  stripe_pi_id          text,
  stripe_si_id          text,
  stripe_customer       text,
  stripe_payment_method text,
  payment_id            uuid        REFERENCES payments(id) ON DELETE SET NULL,
  charge_error          text,
  charge_tries          int         NOT NULL DEFAULT 0,
  charge_key            text,
  charge_amount         int,
  charge_kind           text        CHECK (charge_kind IS NULL OR charge_kind IN ('no_show', 'late_cancel')),
  charge_pi_id          text,
  charge_started_at     timestamptz,
  email_asked           boolean     NOT NULL DEFAULT false,
  emailed_at            timestamptz,
  email_error           text,
  created_at            timestamptz NOT NULL DEFAULT now(),
  updated_at            timestamptz NOT NULL DEFAULT now()
);

-- One live request a booking: a new one only after the last was cancelled or expired.
CREATE UNIQUE INDEX IF NOT EXISTS deposit_requests_one_live
  ON deposit_requests (booking_id) WHERE status NOT IN ('cancelled', 'expired');
CREATE INDEX IF NOT EXISTS idx_deposit_requests_open ON deposit_requests (pay_by) WHERE status = 'open';
CREATE INDEX IF NOT EXISTS idx_deposit_requests_tenant ON deposit_requests (tenant_id, booking_id);
CREATE UNIQUE INDEX IF NOT EXISTS deposit_requests_pi ON deposit_requests (stripe_pi_id) WHERE stripe_pi_id IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS deposit_requests_si ON deposit_requests (stripe_si_id) WHERE stripe_si_id IS NOT NULL;

ALTER TABLE deposit_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE deposit_requests FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS deposit_requests_tenant_isolation ON deposit_requests;
CREATE POLICY deposit_requests_tenant_isolation ON deposit_requests
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid
         OR current_setting('app.bypass_rls', true) = 'on');

DROP TRIGGER IF EXISTS trg_deposit_requests_updated_at ON deposit_requests;
CREATE TRIGGER trg_deposit_requests_updated_at
  BEFORE UPDATE ON deposit_requests
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();
