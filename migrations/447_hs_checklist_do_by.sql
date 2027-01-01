-- 447: the day a weekly or monthly checklist is to be done by (docs/claude/areas/hs.md).
--
-- due_day_of_week and due_day_of_month (083) were only shown. From here they
-- count: the checklist is one of the day's checks from that day on, not from
-- the first day of its week or month (shared/checklistDue.js). Null is the end
-- of it: Sunday, or the month's last day.
--
-- The month can name any day now, 29 to 31 included: a shorter month takes its
-- last day.
ALTER TABLE checklist_templates DROP CONSTRAINT IF EXISTS checklist_templates_due_day_of_month_check;
ALTER TABLE checklist_templates ADD CONSTRAINT checklist_templates_due_day_of_month_check
  CHECK (due_day_of_month BETWEEN 1 AND 31);

-- Monday and the 1st are what the form filled in by itself while the day meant
-- nothing. Kept, every such checklist would be late from the second day of its
-- week or month: they go to the end of it, and any other day stays.
UPDATE checklist_templates SET due_day_of_week  = NULL WHERE due_day_of_week  = 1;
UPDATE checklist_templates SET due_day_of_month = NULL WHERE due_day_of_month = 1;
