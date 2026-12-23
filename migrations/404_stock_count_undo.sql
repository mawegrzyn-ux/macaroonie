-- 404_stock_count_undo.sql
--
-- inventory.count-undo (wave 6, 23 Dec 2026): an approval undone. Stock manage
-- sends an approved count back to waiting for approval (submitted), with why;
-- on hand goes back to what it was without it. The open stock periods it
-- opened or closed go, and the full counts either side of it make one period
-- again. Refused while a period it opens or closes is closed (reopen that
-- period first). Each undo is kept on the count: [{ by, ref, at, note }].
ALTER TABLE stock_counts ADD COLUMN approval_undos jsonb NOT NULL DEFAULT '[]'::jsonb;
