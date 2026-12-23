-- 406_menus_tag_old_codes.sql
--
-- A published menu keeps the codes its dishes' tags had when it was
-- published, and is read with the tags as they are now. So a tag whose code
-- was changed, or that was joined to another, dropped off every live menu
-- until the menu was published again: guests no longer saw the allergen.
-- The codes a tag had before stay with it here, and the live menus are read
-- with them (shared/menuTags.js tagsByAnyCode()).

ALTER TABLE menu_dietary_tags ADD COLUMN old_codes text[] NOT NULL DEFAULT '{}';
