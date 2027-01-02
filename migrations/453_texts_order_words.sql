-- 453_texts_order_words.sql
--
-- A venue's own words for the text with a phone order's link (docs/TEXT_MESSAGES.md 5,
-- 2 Jan 2027). NULL: the standard words (shared/texts.js KINDS.order_pay).

ALTER TABLE text_venue_settings ADD COLUMN IF NOT EXISTS order_words text;
