-- Rota: a tip pot's On or Off has no Remove any more (RR2, 10 Dec 2026).
-- A switch-off is undone by switching the pot on again from that week with
-- its sources ticked (the pot editor), and a switch-on by the bin from that
-- week, so nothing reads what the bin's switch-off did to the sources.
-- rota_rule_changes.took (migration 342) and its CHECK go.
ALTER TABLE rota_rule_changes DROP CONSTRAINT IF EXISTS rota_rule_changes_took;
ALTER TABLE rota_rule_changes DROP COLUMN IF EXISTS took;
