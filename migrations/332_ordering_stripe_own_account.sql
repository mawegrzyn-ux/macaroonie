-- 332_ordering_stripe_own_account.sql
--
-- A group's own Stripe account, not linked to the platform (1 Dec 2026).
-- Until now every card payment went through Stripe Connect (migration 215):
-- the platform's key with the group's connected account in the
-- Stripe-Account header, and the platform's online ordering fee as an
-- application fee. A platform admin can now set a group to take card
-- payments on its own Stripe account instead (the Platform page, a tenant's
-- Card payments): the group's owner or admin types the account's secret key
-- (or a restricted key) and publishable key, the API checks them with Stripe
-- (GET /v1/account), makes a webhook endpoint on that account
-- (POST /v1/webhook_endpoints) pointing at
-- /webhooks/payments/stripe-own/<token>, and keeps its signing secret. No
-- platform fee is taken in this mode: Stripe allows an application fee only
-- through Connect. See services/stripeConnect.js stripeFor().
--
--   stripe_mode                 'connect' (the default, as before) or 'own'
--   stripe_own_secret           the secret or restricted key (sealed, vault.js SEALED)
--   stripe_own_secret_hint      its last four
--   stripe_own_publishable      the publishable key (public by design: Stripe.js needs it)
--   stripe_own_account_id       the account the keys are for (acct_...), as Stripe
--                               says; stored with each payment (stripe_account) so a
--                               refund later knows which account it was on
--   stripe_own_account_name     the business name on it
--   stripe_own_livemode         true for live keys, false for test keys
--   stripe_own_charges_enabled  what Stripe last said: live keys are ready only
--                               while it is true (test keys take test payments anyway)
--   stripe_own_checked_at       when we last asked
--   stripe_own_key_refused_at   when Stripe refused the saved secret key on Check again
--                               (a 401: rolled or deleted in its dashboard): not ready
--                               until keys are saved again or Stripe takes it again.
--                               Kept apart from stripe_own_charges_enabled, which is
--                               what Stripe says of the account, not of the key
--   stripe_own_webhook_id       the endpoint made on the account (we_...)
--   stripe_own_webhook_secret   its signing secret (whsec_..., sealed)
--   stripe_own_webhook_hash     sha256 of the token in the endpoint's address
--                               (the token itself is kept nowhere)
--   stripe_own_domains          [{ domain, id, ok, error }]: the site's addresses
--                               registered for Apple Pay / Google Pay on the own account
--   stripe_own_set_by, stripe_own_set_at  who saved the keys, and when
--   stripe_own_accounts         every account the group has saved own keys for, kept
--                               when it goes back to Connect: the platform's key can't
--                               reach those, while it still reaches any account the
--                               group connected before (Unlink, Connect again)
--
-- With each card payment, beside the account it was paid to (stripe_account,
-- order_payments.raw.account), whether it was a live or a test payment: an
-- account's test and live keys share its id, and a test payment can't be
-- read or refunded with live keys (or the other way round). Null for a
-- payment taken before this (not checked).
--   voucher_sales.stripe_livemode, payments.stripe_livemode (order_payments.raw.livemode)

ALTER TABLE tenants
  ADD COLUMN IF NOT EXISTS stripe_mode                text        NOT NULL DEFAULT 'connect',
  ADD COLUMN IF NOT EXISTS stripe_own_secret          text,
  ADD COLUMN IF NOT EXISTS stripe_own_secret_hint     text,
  ADD COLUMN IF NOT EXISTS stripe_own_publishable     text,
  ADD COLUMN IF NOT EXISTS stripe_own_account_id      text,
  ADD COLUMN IF NOT EXISTS stripe_own_account_name    text,
  ADD COLUMN IF NOT EXISTS stripe_own_livemode        boolean,
  ADD COLUMN IF NOT EXISTS stripe_own_charges_enabled boolean     NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS stripe_own_checked_at      timestamptz,
  ADD COLUMN IF NOT EXISTS stripe_own_key_refused_at  timestamptz,
  ADD COLUMN IF NOT EXISTS stripe_own_webhook_id      text,
  ADD COLUMN IF NOT EXISTS stripe_own_webhook_secret  text,
  ADD COLUMN IF NOT EXISTS stripe_own_webhook_hash    text,
  ADD COLUMN IF NOT EXISTS stripe_own_domains         jsonb       NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS stripe_own_set_by          text,
  ADD COLUMN IF NOT EXISTS stripe_own_set_at          timestamptz,
  ADD COLUMN IF NOT EXISTS stripe_own_accounts        text[]      NOT NULL DEFAULT '{}';

ALTER TABLE voucher_sales ADD COLUMN IF NOT EXISTS stripe_livemode boolean;
ALTER TABLE payments      ADD COLUMN IF NOT EXISTS stripe_livemode boolean;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'tenants_stripe_mode_check') THEN
    ALTER TABLE tenants ADD CONSTRAINT tenants_stripe_mode_check CHECK (stripe_mode IN ('connect', 'own'));
  END IF;
END $$;

-- The own webhook finds its group by the token's hash (system mode).
CREATE UNIQUE INDEX IF NOT EXISTS tenants_stripe_own_webhook_hash
  ON tenants (stripe_own_webhook_hash) WHERE stripe_own_webhook_hash IS NOT NULL;
