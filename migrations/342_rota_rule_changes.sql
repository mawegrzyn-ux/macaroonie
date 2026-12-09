-- 342_rota_rule_changes.sql
--
-- Rota rules by week (RR1, 9 Dec 2026). Changing a tip or pay rule used to
-- change every week already on the rota: turning tip rounding off re-shared
-- past weeks' tips. Now each rule field of a subject keeps a timeline of
-- (from_week, value), and a week uses the row with the latest from_week on
-- or before its Monday (services/rotaRules.js, loadRuleBook() in
-- services/rotaWeeks.js).
--
--   rota_rule_changes  one row per change of one rule field from a week.
--                      No rows for a field = its live column applies to every
--                      week (how every rule worked before this). When a
--                      field has rows, its live column holds the value of its
--                      last row, which is always this week's value (there
--                      are no changes for a later week). '-infinity' is the
--                      value before the field's first change. value is
--                      checked by the RULES registry's Zod schemas: numbers,
--                      'HH:MM:SS' times, enum words, booleans, a [{ name,
--                      pct }] list for surcharges, and a uuid or null for
--                      staff.role_id and source.pot (no foreign key: the role
--                      and pot deletes look in these values themselves).
--                      The subject is the shift, role, person, person and
--                      shift (staff.shift_rate), tip pot or service charge
--                      source the rule belongs to; the two tip rounding
--                      rules belong to the group (no subject). changed_by
--                      is who made the change (whoDid(): the person switched
--                      in on a shared device, else the account's email).
--                      took is set only on a pot.active row with value false
--                      written by the bin's switch-off (DELETE /pots/:id):
--                      what that save did to the sources it changed, so
--                      that removing the row puts them back
--                      (removeRuleChange()). An array of { source_id,
--                      before, after }: the source's source.pot timeline
--                      from the row's week on, as it was before the save
--                      and as the save left it. Each list is [{ from_week,
--                      value }]: first { from_week: null, value } with the
--                      value in force just before the row's week, then each
--                      row from that week on ('YYYY-MM-DD', a pot id or
--                      null). [] = the switch-off took no source. Every
--                      other row has none (null), as has an Off row written
--                      any other way. A save that replaces the row drops
--                      its took with it, except a switch-off's, which takes
--                      it into its own Off row's took (a source still as the
--                      earlier switch-off left it is recorded from before
--                      that one), so its undo puts back both.
--
-- Shifts switched off today still count for hourly periods in every week
-- (rotaCalc.js entryPieces()); from now on a switched-off shift stops
-- counting from the week it is switched off. So that past weeks don't move,
-- in a group with hourly periods before this week each shift that is off
-- today is recorded as on before this week and off from this week's Monday
-- (Europe/London): it counted for those periods. In any other group nothing
-- is written, so the live value (off) holds for every week, as it did
-- before. The seed's rows have no changed_by (nobody made them).

CREATE TABLE IF NOT EXISTS rota_rule_changes (
  id          uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id   uuid        NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  rule        text        NOT NULL CHECK (rule IN (
                'tip_round_to', 'tip_round_mode',
                'shift.points', 'shift.start_time', 'shift.end_time', 'shift.active',
                'role.points_multiplier',
                'staff.role_id', 'staff.pay_type', 'staff.pay_basis', 'staff.default_rate',
                'staff.pay_method', 'staff.bank_amount', 'staff.shift_rate',
                'pot.distribution', 'pot.surcharges', 'pot.payout_method', 'pot.payout_to', 'pot.active',
                'source.pot')),
  shift_id    uuid        REFERENCES rota_shifts(id)     ON DELETE CASCADE,
  role_id     uuid        REFERENCES staff_roles(id)     ON DELETE CASCADE,
  staff_id    uuid        REFERENCES cash_staff(id)      ON DELETE CASCADE,
  pot_id      uuid        REFERENCES tip_pots(id)        ON DELETE CASCADE,
  source_id   uuid        REFERENCES cash_sc_sources(id) ON DELETE CASCADE,
  from_week   date        NOT NULL CHECK (from_week = '-infinity'::date OR EXTRACT(ISODOW FROM from_week) = 1),
  value       jsonb       NOT NULL,
  changed_by  text,
  changed_at  timestamptz NOT NULL DEFAULT now(),
  took        jsonb,
  CONSTRAINT rota_rule_changes_took CHECK (took IS NULL OR (rule = 'pot.active' AND jsonb_typeof(took) = 'array')),
  CONSTRAINT rota_rule_changes_subject CHECK (CASE
    WHEN rule IN ('tip_round_to', 'tip_round_mode')
      THEN num_nonnulls(shift_id, role_id, staff_id, pot_id, source_id) = 0
    WHEN rule = 'staff.shift_rate'
      THEN staff_id IS NOT NULL AND shift_id IS NOT NULL AND num_nonnulls(role_id, pot_id, source_id) = 0
    WHEN rule LIKE 'shift.%'
      THEN shift_id IS NOT NULL AND num_nonnulls(role_id, staff_id, pot_id, source_id) = 0
    WHEN rule LIKE 'role.%'
      THEN role_id IS NOT NULL AND num_nonnulls(shift_id, staff_id, pot_id, source_id) = 0
    WHEN rule LIKE 'staff.%'
      THEN staff_id IS NOT NULL AND num_nonnulls(shift_id, role_id, pot_id, source_id) = 0
    WHEN rule LIKE 'pot.%'
      THEN pot_id IS NOT NULL AND num_nonnulls(shift_id, role_id, staff_id, source_id) = 0
    WHEN rule = 'source.pot'
      THEN source_id IS NOT NULL AND num_nonnulls(shift_id, role_id, staff_id, pot_id) = 0
    ELSE false END)
);
CREATE UNIQUE INDEX IF NOT EXISTS rota_rule_changes_key ON rota_rule_changes
  (tenant_id, rule, shift_id, role_id, staff_id, pot_id, source_id, from_week) NULLS NOT DISTINCT;

ALTER TABLE rota_rule_changes ENABLE ROW LEVEL SECURITY;
ALTER TABLE rota_rule_changes FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation ON rota_rule_changes;
CREATE POLICY tenant_isolation ON rota_rule_changes
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid
         OR current_setting('app.bypass_rls', true) = 'on');

-- Shifts off today, in a group with hourly periods (entries without a
-- shift) before this week: on before this week, off from this week's Monday.
INSERT INTO rota_rule_changes (tenant_id, rule, shift_id, from_week, value, changed_by)
SELECT s.tenant_id, 'shift.active', s.id, w.from_week, w.value, NULL
  FROM rota_shifts s
 CROSS JOIN LATERAL (VALUES
        ('-infinity'::date, 'true'::jsonb),
        (date_trunc('week', now() AT TIME ZONE 'Europe/London')::date, 'false'::jsonb)) AS w(from_week, value)
 WHERE NOT s.is_active
   AND EXISTS (SELECT 1 FROM rota_entries e
                WHERE e.tenant_id = s.tenant_id AND e.shift_id IS NULL
                  AND e.work_date < date_trunc('week', now() AT TIME ZONE 'Europe/London')::date)
   AND NOT EXISTS (SELECT 1 FROM rota_rule_changes h
                    WHERE h.tenant_id = s.tenant_id AND h.rule = 'shift.active' AND h.shift_id = s.id)
ON CONFLICT DO NOTHING;
