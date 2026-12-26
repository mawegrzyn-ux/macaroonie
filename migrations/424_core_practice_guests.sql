-- 424: what a practice location has none of (docs/PRACTICE_LOCATION.md 3), step 2.
SET LOCAL lock_timeout = '4s';

-- Guests, members and gift vouchers are the whole group's real ones: from the
-- practice location none is seen, made or changed. A write there is refused.
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['customers', 'loyalty_members', 'loyalty_member_rewards', 'loyalty_codes', 'loyalty_sessions', 'loyalty_identities',
    'loyalty_ledger', 'loyalty_redemptions', 'loyalty_wallet_devices',
    'vouchers', 'voucher_batches', 'voucher_emails', 'voucher_holds', 'voucher_issues', 'voucher_sales'] LOOP
    EXECUTE format('CREATE POLICY practice_none ON %I AS RESTRICTIVE USING ((SELECT practice_here()) IS NULL)', t);
  END LOOP;
END $$;

-- Nothing goes to a printer from there: a ticket is kept, as printed, for the pages that show it.
CREATE FUNCTION practice_no_print() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.status IN ('queued', 'printing') AND EXISTS (SELECT 1 FROM practice_venues WHERE venue_id = NEW.venue_id) THEN
    NEW.status := 'printed';
    NEW.printed_at := COALESCE(NEW.created_at, now());
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER practice_no_print BEFORE INSERT OR UPDATE OF status ON pos_print_jobs FOR EACH ROW EXECUTE FUNCTION practice_no_print();

-- Numbers and codes the group counts up are counted apart: one the practice
-- location took, which real work can't see, never stands in its way.
DO $$
DECLARE r record;
BEGIN
  FOR r IN SELECT * FROM (VALUES
    ('purchase_orders', 'number', 'CONSTRAINT purchase_orders_tenant_id_number_key'),
    ('purchase_returns', 'number', 'CONSTRAINT purchase_returns_tenant_id_number_key'),
    ('screens', 'short_code', 'CONSTRAINT screens_tenant_id_short_code_key'),
    ('stock_transfers', 'number', NULL)) AS x(t, col, was) LOOP
    EXECUTE format('ALTER TABLE %I ADD COLUMN practice_venue_id uuid DEFAULT practice_here() REFERENCES venues(id) ON DELETE CASCADE', r.t);
    IF r.was IS NULL THEN DROP INDEX stock_transfers_number; ELSE EXECUTE format('ALTER TABLE %I DROP %s', r.t, r.was); END IF;
    EXECUTE format('CREATE UNIQUE INDEX %I ON %I (tenant_id, %I, practice_venue_id) NULLS NOT DISTINCT', r.t || '_' || r.col || '_uq', r.t, r.col);
  END LOOP;
END $$;
