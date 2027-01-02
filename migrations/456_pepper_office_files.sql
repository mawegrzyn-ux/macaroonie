-- 456_pepper_office_files.sql
--
-- Word, Excel and PowerPoint files in Pepper's chat (2 Jan 2027). The file
-- itself stays in data, as the others do; read_text is what it says, read
-- once when it was attached (api/src/services/officeRead.js), and is what
-- the model is given with every request of that chat.
--
--   kind  image | pdf | text | word | excel | powerpoint

ALTER TABLE ai_attachments DROP CONSTRAINT IF EXISTS ai_attachments_kind_check;
ALTER TABLE ai_attachments ADD CONSTRAINT ai_attachments_kind_check
  CHECK (kind IN ('image', 'pdf', 'text', 'word', 'excel', 'powerpoint'));

ALTER TABLE ai_attachments ADD COLUMN IF NOT EXISTS read_text text;
ALTER TABLE ai_attachments DROP CONSTRAINT IF EXISTS ai_attachments_read_text_check;
ALTER TABLE ai_attachments ADD CONSTRAINT ai_attachments_read_text_check
  CHECK ((read_text IS NOT NULL) = (kind IN ('word', 'excel', 'powerpoint')));
