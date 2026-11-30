-- 325: guest accounts apart from the points programme (gift vouchers step A1,
-- 30 Nov 2026; docs/VOUCHERS.md section 3).
--
-- A guest account is a loyalty_members row: one per email per tenant, with its
-- sign-in (loyalty_codes, loyalty_sessions), consents and global identity.
-- Until now every row was a member of the points programme. From here a row
-- can be an account only: made for gift vouchers while the programme is off,
-- or made and not joined yet. It earns nothing and has no card.
--
--   loyalty_programmes.accounts_open   accounts stay open while the programme
--                                      is off (only Vouchers sets it, through
--                                      loyaltySvc.setAccountsOpen())
--   loyalty_members.loyalty_joined_at  when the person joined the programme;
--                                      NULL = an account only. Every existing
--                                      member is in it, from when they first
--                                      joined (a closed membership opened
--                                      again kept its first row's created_at)
--   joined_channel 'voucher'           an account made while buying a voucher
--
-- consent gains an account entry ({ text, at }) for account-only joins; that
-- is jsonb and needs nothing here. consent.terms stays the programme's words.

ALTER TABLE loyalty_programmes ADD COLUMN IF NOT EXISTS accounts_open boolean NOT NULL DEFAULT false;

ALTER TABLE loyalty_members ADD COLUMN IF NOT EXISTS loyalty_joined_at timestamptz;
UPDATE loyalty_members SET loyalty_joined_at = LEAST(joined_at, created_at) WHERE loyalty_joined_at IS NULL;

ALTER TABLE loyalty_members DROP CONSTRAINT IF EXISTS loyalty_members_joined_channel_check;
ALTER TABLE loyalty_members ADD CONSTRAINT loyalty_members_joined_channel_check
  CHECK (joined_channel IS NULL OR joined_channel IN ('web', 'till', 'kiosk', 'online', 'staff', 'voucher'));
