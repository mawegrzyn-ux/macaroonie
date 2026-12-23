-- The office's look is the group's (docs/OFFICE_UI.md 9, shell outstanding
-- 755): the colour the office is drawn in (null = the standard one), kept
-- until now in each browser, and whether the menu down the left takes it or
-- is dark. Read by GET /api/me, written by PUT /api/office-look.
ALTER TABLE tenants
  ADD COLUMN office_colour text CHECK (office_colour ~ '^#[0-9a-f]{6}$'),
  ADD COLUMN office_rail   text NOT NULL DEFAULT 'colour' CHECK (office_rail IN ('colour', 'dark'));
