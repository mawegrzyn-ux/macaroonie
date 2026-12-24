-- A stock save sent again after a lost answer (stock outstanding 773): logging
-- waste, sending stock and an adjustment each made a second record. The window
-- (or the plain form) makes a key and sends it with the save; the record keeps
-- it with a hash of what was sent, so the same save again is answered with the
-- record already made, and a changed one is refused (savedBefore() in
-- api/src/services/stockSvc.js). Null: saved without a key (Pepper's card is
-- its own, the simulator and other callers send none), or let go of when the
-- record was undone, reversed or cancelled.
ALTER TABLE stock_waste
  ADD COLUMN save_key  uuid,
  ADD COLUMN save_hash text;
ALTER TABLE stock_transfers
  ADD COLUMN save_key  uuid,
  ADD COLUMN save_hash text;
ALTER TABLE stock_adjustments
  ADD COLUMN save_key  uuid,
  ADD COLUMN save_hash text;

CREATE UNIQUE INDEX stock_waste_save_key       ON stock_waste       (tenant_id, save_key) WHERE save_key IS NOT NULL;
CREATE UNIQUE INDEX stock_transfers_save_key   ON stock_transfers   (tenant_id, save_key) WHERE save_key IS NOT NULL;
CREATE UNIQUE INDEX stock_adjustments_save_key ON stock_adjustments (tenant_id, save_key) WHERE save_key IS NOT NULL;
