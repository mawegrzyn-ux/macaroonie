-- One name for one page (docs/OFFICE_UI.md 8): the page called Menu
-- translations was Translations in the side menu. New groups and Reset to
-- defaults take the name from shared/nav/menus.js. A saved menu's link takes it
-- only where it still has a name the standard menu or the page list gave it:
-- a name a group typed itself stays. A second run changes nothing.
UPDATE nav_items
   SET label = 'Menu translations', updated_at = now()
 WHERE kind = 'link' AND route = '/menus/translations' AND label IN ('Translations', 'Menu translations (kiosks)');
