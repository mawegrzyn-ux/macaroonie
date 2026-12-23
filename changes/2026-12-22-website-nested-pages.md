# Pages in the Page builder's menu, pages and modals apart, and pages inside pages

- Website, Page builder: the menu on the left lists your pages under **Pages** (New page, All pages, Home, then every page) and your pop-ups under **Modals** (New modal, All modals, then every modal). Tap a page or modal to open it on its own: its title, its address, then its builder. Edit details opens its title, address, Opens as, Inside, Published and search settings.
- Pages inside pages: choose **Inside** in a page's details, or **New page inside** on a page, and its address says so (`/p/menus/lunch`). Pages go 3 levels deep at most. In the menu a page with pages inside has an arrow to show or hide them. A page with pages inside can't be deleted or made a modal until they are moved out or deleted.
- Each address (the last part, its slug) is still used once on the site, or once per location, even inside different pages.
- Moving a page, or renaming or moving the page it sits inside, changes its address. Its old address forwards to the new one, and the check before you publish warns about every link to the old address (on your pages, and in the header and footer) so you can change it; the link picker shows an old address with Use the new address. A renamed page's own old address goes nowhere: the check lists links to it.
- The check also warns when a published page sits inside a page that isn't published: the page above shows Page not found while the one inside it is live.
- All pages shows your pages as a tree; drag a page to change its place among the pages beside it, and drag modals in All modals. The menu follows the new order.
- The Publish window lists a moved page with its new address, and a new order once as Page order. Rolling back from History brings back where each page sat; a page made since that can't stay where it was moves to the top level, and the confirm says so.
- A new location set up as a copy of another gets that location's pages, inside each other as they were.
- Migration 378 (`website_pages.parent_id` and `path`).
