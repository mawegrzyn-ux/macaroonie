// src/pages/docs/navigation.jsx
// The Docs page's "Navigation" section. Docs.jsx gathers every file in this
// folder (except parts.jsx) and shows them by order, then id.
import { H2, H3, P, Mono, DataTable } from './parts.jsx'

export const id = 'navigation'
export const label = 'Side menu'
export const order = 230

// ── NAVIGATION & LAUNCHER ───────────────────────
export function Section() {
  return (
    <section id="navigation" data-doc="">
      <H2>Side menu</H2>
      <P>
        The menu is a tree per tenant, arranged on the Side menu page (migration 091), pruned to the
        person&apos;s role by the server and sent with <Mono>/api/me</Mono>. The office draws it as a rail.
      </P>
      <H3>The office&apos;s shell</H3>
      <P>
        <Mono>AppShell.jsx</Mono> (<Mono>admin/src/components/layout</Mono>) holds the rail, the bar above every page,
        the page on its white sheet, Pepper&apos;s drawer, the search window, the leave question and the shared
        device&apos;s person. The design is <Mono>docs/OFFICE_UI.md</Mono> section 5 (Counter step 3, 23 Dec 2026).
      </P>
      <DataTable
        head={['File', 'What it does']}
        rows={[
          ['Rail.jsx, railRule.js', 'The keys: the tree\'s top level (railSections()), as many as fit the height, two to eight (keysThatFit()), the rest under More. A section with one page is a link; others open a panel of their pages with navDescription(). The key lit is the section of the longest menu address the path is under (linkAt()). An icon is the section\'s own (nav_items.icon), else the standard one by its name (shared/nav/sections.js), else its first page\'s (sectionIcon()). The person\'s panel has Help, Switch restaurant, privacy, delete account and Sign out. Platform admins get the Platform section (platformPages.js), which the search reads too.'],
          ['WhereBar.jsx', 'The venue, what is late there (Home\'s ops-today feed, read every five minutes away from Home), Find a page and Ask Pepper.'],
          ['venue.jsx, venueRule.js', 'One venue for every page, kept in this browser per group (localStorage maca_venue:<tenant id>). OfficeVenueProvider is in AppShell. A page that works at one venue calls usePageVenue(venues, { onPick, keepsWork, storageKey }) for [venueId, setVenueId]: that also tells the bar to offer the choice; a page that doesn\'t gets "Every venue". Another venue goes through the leave guard unless keepsWork. onPick clears what was open at the old venue, or returns true to make the change itself (Forecast asks its own question). Outside the office (the phone app shares the rota and stock parts) the page keeps a choice of its own under storageKey. useVenueChoice() (staff) and usePosVenue() (till) are thin wrappers.'],
          ['icons.js', 'resolveIcon(name): any lucide icon by name, a ring for one that isn\'t.'],
          ['pages/NotFound.jsx', 'The office\'s route * (routes/shell.jsx): an address with no page.'],
          ['components/bookings/TimelineViewMenu.jsx', 'The Timeline\'s Refresh, Full screen and View switches, which were in the sidebar. The choices are in contexts/TimelineSettingsContext.jsx (localStorage).'],
        ]}
      />
      <P>
        Tests: <Mono>api/test/shell-rail.test.mjs</Mono> (the rail&apos;s and the venue&apos;s rules),{' '}
        <Mono>api/test/shell-office-look.test.mjs</Mono>, <Mono>shared/test/navSearch.test.mjs</Mono>.
      </P>
      <H3>The group&apos;s look</H3>
      <P>
        <Mono>tenants.office_colour</Mono> (null = the standard <Mono>#630812</Mono>) and{' '}
        <Mono>tenants.office_rail</Mono> (<Mono>colour</Mono> or <Mono>dark</Mono>), migration 402.{' '}
        <Mono>GET /api/me</Mono> sends them as <Mono>office_look</Mono>; <Mono>PUT /api/office-look</Mono>{' '}
        (<Mono>routes/officeLook.js</Mono>, Settings Manage) saves them. Each shell hands them on with{' '}
        <Mono>useGroupLook(me)</Mono> (<Mono>SettingsContext.jsx</Mono>), which works out every shade
        (<Mono>lib/officeColours.js</Mono>: <Mono>officeColours()</Mono>, <Mono>railColours()</Mono>) and keeps
        the last look seen in this browser for the first paint only. Settings&apos;s card is{' '}
        <Mono>components/settings/OfficeLook.jsx</Mono>.
      </P>
      <H3>Schema</H3>
      <DataTable
        head={['Table / column', 'Purpose']}
        rows={[
          ['nav_items', 'Self-referencing tree (parent_id → nav_items.id, ON DELETE CASCADE). kind is \'section\' (pure grouping label, no route) or \'link\' (route required). module ties an item to the existing tenant_modules/tenant_roles permission system. hidden_role_ids uuid[] is an ADDITIONAL hide on top of module gating. (show_in_launcher and launcher_sort_order, the Launcher\'s tiles, were dropped by migration 274.)'],
          ['nav_items.description', 'Migration 241. The entry\'s own words on what it is for, at most 260 characters (CHECK nav_items_description_len). NULL = the page\'s standard description from shared/navSearch.js. See Descriptions below.'],
        ]}
      />
      <H3>API — /api/nav</H3>
      <P>
        Every route requires <Mono>requirePermission('nav_designer', 'view' | 'manage')</Mono>
        — owner-only <Mono>manage</Mono> by default (see <Mono>modules.js</Mono>).
      </P>
      <DataTable
        head={['Method', 'Path', 'Purpose']}
        rows={[
          ['GET', '/route-catalog', 'Static list of every real admin-portal route + a suggested icon/label/module — the designer can only ever point a link at a known page, never an arbitrary URL. Each page also carries its standard description (NAV_DESCRIPTIONS), which the designer shows as the Description box\'s placeholder.'],
          ['GET', '/items', 'Flat list of active nav_items for the tenant.'],
          ['POST', '/items', 'Create a section or link. New items land at the end of their sibling list.'],
          ['PATCH', '/items/reorder', 'Body { parent_id, ids } — re-sequences sort_order for one sibling list (move up/down).'],
          ['PATCH', '/items/:id/reparent', 'Body { parent_id, index } — moves an item to a new parent at a position: a page dropped on another section goes at its end, one dropped on a page\'s row takes its place. The page never offers a place inside the item itself; the route only refuses the item as its own parent.'],
          ['PATCH', '/items/:id', 'Generic field update (label, icon, route, module, description, hidden_role_ids, is_active, …). description (also on POST) is trimmed, an empty one becomes null (= the standard words), and one over 260 characters is a 400. route (also on POST) must be a page of the app: it starts with a slash and sameOriginPath() (shared/links.js) keeps it as a path of the office, so //host, /\\host, a whole address, javascript: or a word without a slash is a 400 (since 18 Dec 2026; the menu draws routes with React Router\'s Link, which leaves the site for an address of another host). It is not held to the catalogue: a deep link such as /rota?tab=week is fine.'],
          ['DELETE', '/items/:id', 'Hard delete — children cascade via the FK.'],
          ['POST', '/reset', 'Deletes every nav_items row for the tenant and re-seeds via seedDefaultNav().'],
        ]}
      />
      <H3>The menu search</H3>
      <P>
        The menu search (8 Nov 2026; since Pepper-first step 2c it is the ask bar, see Home, pins and
        the ask bar) finds the links that fit what was typed. The rules are one shared file, <Mono>shared/navSearch.js</Mono>:{' '}
        <Mono>searchTerms()</Mono> splits the query into words and drops filler
        (<Mono>STOP_WORDS</Mono> — articles, question words and doing-words like
        <Mono> change</Mono>/<Mono>edit</Mono>; when every word is filler the words themselves
        are used, so &ldquo;whats new&rdquo; still finds What&apos;s new), and{' '}
        <Mono>searchNavTree(nodes, query)</Mono> walks a tree in <Mono>/api/me</Mono>&apos;s{' '}
        <Mono>nav_tree</Mono> shape and keeps a link when <em>every</em> term prefix-matches a
        word in its label, its route&apos;s own words, its page&apos;s{' '}
        <Mono>NAV_KEYWORDS</Mono> entry, its description (since migration 241), or an
        ancestor&apos;s label. A page whose record names the whole query among its <Mono>asks</Mono>{' '}
        (&ldquo;new booking&rdquo;, &ldquo;close a day&rdquo;; <Mono>askHit()</Mono>, <Mono>ASK_SCORE</Mono>) comes
        first; the rest are ranked by where the terms hit (<Mono>SEARCH_WEIGHTS</Mono>: own
        label 4, keywords/route 3, description 2, ancestors 1; see Descriptions below). A term
        also hits a word that is the same word in another form (12 Nov 2026):{' '}
        <Mono>wordForms()</Mono> gives a word and itself without a plural ending
        (<Mono>designers</Mono> → <Mono>designer</Mono>, <Mono>dishes</Mono> → <Mono>dish</Mono>,{' '}
        <Mono>allergies</Mono> → <Mono>allergy</Mono>; never under three letters, a word ending
        in ss keeps its s), and two words match when their forms meet. Such a hit is worth{' '}
        <Mono>FORM_PENALTY</Mono> (0.5) less than the word as typed, so &ldquo;menus&rdquo; puts
        Menus before Menu times, and it is never a prefix: &ldquo;times&rdquo; is the same word
        as &ldquo;time&rdquo;, not the start of &ldquo;timeline&rdquo;.{' '}
        <Mono>NAV_KEYWORDS</Mono>{' '}
        (each page record&apos;s <Mono>keywords</Mono>, below) maps every <Mono>ROUTE_CATALOG</Mono> route to its everyday vocabulary
        (&ldquo;wages&rdquo; for the Rota, &ldquo;allergy&rdquo; for the allergen pages), so a
        link renamed in the designer is still found; <Mono>EXTRA_SEARCH_ROUTES</Mono> covers
        the platform-admin pages that live outside the catalogue.
      </P>
      <P>
        The UI is the ask bar, <Mono>admin/src/components/layout/AskBar.jsx</Mono>: it searches the role-pruned{' '}
        <Mono>nav_tree</Mono> (so results never offer a page the person can&apos;t open) with a Platform section
        added for platform admins (<Mono>searchTreeOf()</Mono>). Tests:{' '}
        <Mono>shared/test/navSearch.test.mjs</Mono> (terms, matching, ranking), plus a drift
        check in <Mono>api/test/nav-default.test.mjs</Mono> — every catalogue route must have
        keywords and no keyword entry may point at a route that is gone, so a new page
        can&apos;t ship without search words.
      </P>
      <P>
        Pepper&apos;s own menu search (9 Nov 2026: <Mono>POST /api/ai/nav-search</Mono>,{' '}
        <Mono>routes/navAi.js</Mono>, picks from refs L1..Ln on the everyday model, shown in the menu as
        Pepper&apos;s picks) was retired with step 2c: one of the three page matchers the strategy made into one.
        Enter in the ask bar now hands the words to Pepper&apos;s chat, whose <Mono>open_page</Mono> finds pages with
        the same <Mono>searchNavTree()</Mono> and answers with a nav card.
      </P>
      <H3>The leave guard: moves that would drop work not saved</H3>
      <P>
        The admin uses <Mono>BrowserRouter</Mono>, so there is no router blocker. The shell asks before its
        own moves instead (<Mono>components/layout/leaveGuard.jsx</Mono>, public). The app&apos;s one signal
        for &ldquo;this page holds work not saved&rdquo; is a <Mono>beforeunload</Mono> listener that cancels,
        read by <Mono>leaveGuarded(window)</Mono> (<Mono>shared/signIn.js</Mono>), which the sign-in renewal
        reads too.
      </P>
      <DataTable
        head={['Piece', 'What it does']}
        rows={[
          ['useUnsavedWork(dirty, onLeave)', 'For a page: keeps the listener on while dirty. A reload or a closed tab then asks through the browser, the sign-in renewal stays put, and the shell asks. onLeave runs on Leave without saving, for a draft kept outside the page: RotaGrid drops the week\'s copy in draftCache. Used by MenuEditor (Menus.jsx), RotaGrid (staff/rota.jsx, so also the Rota dashboard and Home\'s rota form), RoleEditor (Access.jsx), WeekWagesEditor, OrderingSettings, MenuTimes, PosFloor, the print, kiosk, till layout, menu screen and email designers, and Cash-up\'s day and week grid while a refused save is only on the screen. Pages with a listener of their own (ReportBuilder, ReportPageEditor, Vouchers, VoucherDesigner, KitchenDesigner, PageBuilder) need nothing.'],
          ['keptWork(what)', 'For a module that keeps unsaved work in memory while people move about (the rota\'s drafts of other weeks, the forecast\'s): what() names it, or null. Only another restaurant and signing out ask about it (ask(go, { everything: true })), as only they lose it.'],
          ['goNow(go), goer(window)', 'For those two: the shell asks before anything changes, then goNow() runs the move with no question from the browser, whose Cancel would leave the page open in the other restaurant.'],
          ['useLeaveQuestion()', 'For a page\'s own link that closes its editor: leave(go) runs go at once, or after the question. The menu editor\'s All menus uses it.'],
          ['useShellLeave()', 'For the shell\'s own moves: link(to) is a menu link\'s onClick (Rail.jsx, the late count in WhereBar.jsx), held(to, go) a pick in the search (openRow() in AskBar.jsx), whose window closes under the question and which is recorded as picked only when it opens.'],
          ['useLeaveGuardRoot(), LeaveGuardProvider', 'AppShell holds the question and lends it down. It is portalled to the body at z-55: over the menu\'s panel and windows, under Who is this? and the sign-in renewal box. The phone shell lends nothing, so moves there go at once.'],
          ['leaveRule.js', 'The rules with no React: leavesPage(from, to) (another path, or the same path with another query, as /menus?edit=<id> to /menus closes the editor; not the same address or another #part), plainClick(e), holdLeave(e) and the words. Tests: api/test/shell-leave-guard.test.mjs.'],
        ]}
      />
      <P>
        Not asked: the browser&apos;s Back and Forward, other links inside a page (Pepper&apos;s answers, Back
        to the report, Areas on or off on Roles and access) and the Mobile view button. The website&apos;s names
        for this guard (<Mono>components/website-builder/leaveGuard.jsx</Mono>: <Mono>useReportUnsaved()</Mono>,{' '}
        <Mono>useGuard()</Mono>) are the same hooks.
      </P>
      <H3>The designers&apos; top row: saved or not, Undo and Redo</H3>
      <P>
        <Mono>components/layout/designer.jsx</Mono>: <Mono>DesignerBar</Mono> is the one row at the top of the
        kiosk, menu screen board, receipt, till layout, kitchen and order flow designers (Back, the name, Not saved yet, Undo, Redo, the
        designer&apos;s own tools, Discard changes, one filled Save changes, and why a save didn&apos;t work
        under it). <Mono>{'useUndo(draft, setDraft, { key, off })'}</Mono> keeps every change to a draft in state as a
        step, whoever made it: a run of typing in one place is one step, <Mono>key</Mono> is the design open
        now (another one starts over, so change it in the same go as the draft), <Mono>off</Mono> stops both
        while the draft may not change, and <Mono>quietly(fn)</Mono> changes it with no step (the server&apos;s
        tidied copy after a save, something worked out from the change before). Ctrl Z in a box of words is
        the browser&apos;s own. The rules, no React: <Mono>undoRule.js</Mono>, tested by{' '}
        <Mono>api/test/shell-designer-undo.test.mjs</Mono>.
      </P>
      <P>
        When the server&apos;s copy comes back changed (a save, a return to the tab),{' '}
        <Mono>{'freshCopy({ base, draft, fresh })'}</Mono> says what to do with it: <Mono>same</Mono>,{' '}
        <Mono>take</Mono> (nothing here is unsaved: on screen through <Mono>quietly()</Mono>) or{' '}
        <Mono>theirs</Mono> (someone else saved it under changes made here: those stay, the fresh copy is the new{' '}
        <Mono>base</Mono>, so Discard changes shows it, and <Mono>DesignerBar</Mono>&apos;s <Mono>others</Mono>{' '}
        says so in the words of <Mono>othersSaved()</Mono>). What a save answered is the base first, so a
        page&apos;s own save is never someone else&apos;s. The kiosk, board, receipt and order flow designers, the
        kitchen flow, and playlists and walls (<Mono>useForm()</Mono> in <Mono>pages/Screens.jsx</Mono>) go by it.
        A read that fails in the background leaves the design on screen: the page for a design that isn&apos;t
        there shows only when nothing is loaded, or on a 404 with nothing unsaved.
      </P>
      <H3>Descriptions</H3>
      <P>
        Every menu entry has a very brief description of what it is for (migration 241, 12 Nov
        2026). The rules are in <Mono>shared/navSearch.js</Mono>:{' '}
        <Mono>NAV_DESCRIPTIONS</Mono> holds the standard description of every{' '}
        <Mono>ROUTE_CATALOG</Mono> page (one sentence, in the words people would type; each page
        record&apos;s <Mono>description</Mono>, below),{' '}
        <Mono>NAV_SECTION_DESCRIPTIONS</Mono> the standard menu&apos;s sections by name (from{' '}
        <Mono>shared/nav/sections.js</Mono>), and{' '}
        <Mono>DESCRIPTION_MAX</Mono> is 260. <Mono>navDescription(node)</Mono> is the one reader:
        the entry&apos;s own <Mono>nav_items.description</Mono> when a group wrote one, else its
        page&apos;s standard one, else (a section) the standard one for its name, else nothing.{' '}
        <Mono>/api/me</Mono>&apos;s <Mono>nav_tree</Mono> carries each node&apos;s stored{' '}
        <Mono>description</Mono>; the fallback is applied where it is read, so a standard
        description changed in code reaches every group that hasn&apos;t written its own.
      </P>
      <DataTable
        head={['Where', 'What happens']}
        rows={[
          ['Search (matchLink())', 'A term counts once, at the best place it hits: the link\'s own name 4, its page\'s search words or route 3, its description 2, a section above it 1 (SEARCH_WEIGHTS), each 0.5 less when the hit is another form of the word (a plural). Every term must hit somewhere. Results sort by score, then by how many terms are in the link\'s own name (labelHits), then by name. A section\'s description is shown, never searched through its links.'],
          ['Results (AskBar.jsx)', 'Name (ask-result-label, wraps), the description under it (two lines at most, the whole of it in its tooltip), then where the link sits (ask-result-place, from placeText(): a name said once when a section and the link under it share it).'],
          ['The rail (Rail.jsx)', 'Under each page\'s name in a section\'s panel, under a section\'s name in More, and at the top of its panel.'],
          ['Side menu', 'Each page\'s row, and the open section\'s heading, show the description (nav-row-description, data-own when it is the entry\'s own words). The window that adds or changes one (components/side-menu/EntryWindow.jsx) has a What it is for box (nav-description) with the page\'s standard words as its placeholder, a counter to 260 (nav-description-count), a hint (nav-description-hint) and Use the standard words (nav-description-standard). Save waits while it is too long.'],
          ['Pepper', 'open_page returns the page\'s standard description as about (ai/tools/general.js).'],
        ]}
      />
      <P>
        <Mono>api/test/nav-default.test.mjs</Mono> fails when a catalogue route has no description
        or one over 260 characters, so a new page can&apos;t ship without one;{' '}
        <Mono>shared/test/navSearch.test.mjs</Mono> covers the weights, the tie-break, plurals, a
        group&apos;s own words winning and sections not being searched through.
      </P>
      <H3>The designers' own pages</H3>
      <P>
        The same migration gave nine pages that used to sit inside other pages their own
        address, catalogue entry and menu link, so the search can find them by name. No new
        permission modules: each is gated by the module of the page it came out of.
      </P>
      <DataTable
        head={['Entry', 'Address', 'Module', 'Came out of', 'Code']}
        rows={[
          ['Kiosk designer', '/pos/kiosk-designs (a design: /pos/kiosk-designs/:id)', 'pos_setup', 'The designs list at the bottom of Store tech → Kiosks', 'KioskDesignsSection (KiosksSection.jsx), TABS key kiosk-designs; pages/KioskDesigner.jsx'],
          ['Kitchen flow designer', '/pos/kitchen-flow', 'pos_setup', 'The flow at the top of Store tech → Kitchen screens', 'KitchenFlowSection (KitchenSection.jsx), TABS key kitchen-flow; KitchenFlow.jsx'],
          ['Receipt & ticket designer', '/pos/print-designs (a design: /pos/print-designs/:id)', 'pos_setup', 'The designs list on Store tech → What prints where', 'PrintDesignsSection (PrintingSection.jsx), TABS key print-designs; pages/PrintDesigner.jsx'],
          ['Signage boards', '/screens/boards (a board: /screens/boards/:id)', 'screens', 'The Boards tab of Digital signage', 'pages/Screens.jsx page="boards" (SCREEN_PAGES); pages/ScreenDesigner.jsx'],
          ['Signage playlists', '/screens/playlists', 'screens', 'The Playlists tab of Digital signage', 'pages/Screens.jsx page="playlists"'],
          ['Signage walls', '/screens/walls', 'screens', 'The Walls tab of Digital signage', 'pages/Screens.jsx page="walls"'],
          ['Menu print designer', '/menus/print-designs (a menu: /menus/print-designs/:menuId, ?design=<id>)', 'menus', 'The Design print button in the menu editor (still there)', 'pages/MenuPrintDesigns.jsx (the list); pages/MenuDesigner.jsx'],
          ['Page builder', '/website/builder', 'website', 'The Home and Pages & modals sections of Website (its own list has Pages and Pop-ups: Home, each page, All pages, each pop-up, All pop-ups)', 'pages/Website.jsx with the builder prop, components/website/builder.jsx (isBuilderKey() in components/website-builder/pages/shell.js; its list is PagesRail)'],
          ['Booking widget', '/website/reservations-widget', 'website', 'A page that was only linked from Website', 'pages/ReservationsWidget.jsx'],
        ]}
      />
      <P>
        The Store tech pages are <Mono>TABS</Mono> of <Mono>PosSetup.jsx</Mono>, with{' '}
        <Mono>PageLink</Mono> cards (<Mono>components/pos/shared.jsx</Mono>) between each designer
        and the page it came out of (<Mono>kiosk-designer-link</Mono> / <Mono>kiosks-link</Mono>,{' '}
        <Mono>kitchen-flow-link</Mono> / <Mono>kitchen-screens-link</Mono>,{' '}
        <Mono>print-designer-link</Mono> / <Mono>printing-link</Mono>). The four screens pages are
        one component with a <Mono>page</Mono> prop and tabs that go to the others
        (<Mono>screens-pages</Mono>). <Mono>Website.jsx</Mono> is mounted twice (settings and
        builder); a <Mono>?section=</Mono> that lives on the other page is sent there, and the rail
        links between Website, Page builder and Booking widget.
      </P>
      <P>
        <strong>Old addresses</strong> redirect inside the app: <Mono>Moved</Mono> in{' '}
        <Mono>main.jsx</Mono> for <Mono>/pos/kiosks/designs/:id</Mono>,{' '}
        <Mono>/pos/printing/designs/:id</Mono> and <Mono>/menus/:id/design</Mono> (keeping the id
        and the <Mono>?query</Mono>), <Mono>/screens?tab=</Mono> in <Mono>Screens.jsx</Mono>,{' '}
        <Mono>/website?section=</Mono> in <Mono>components/website/settings.jsx</Mono> and <Mono>/reservations-widget</Mono>.
      </P>
      <P>
        <strong>Which link is lit.</strong> The menu lights a link at any address that starts
        with its own, so <Mono>/website</Mono> would light beside <Mono>/website/builder</Mono> and{' '}
        <Mono>/screens</Mono> beside <Mono>/screens/boards</Mono>. <Mono>exactRoutes(tree)</Mono>{' '}
        (<Mono>shared/navSearch.js</Mono>) returns the links whose address another link&apos;s
        begins with (followed by a slash), plus the home page; <Mono>AppShell.jsx</Mono> gives
        those <Mono>end</Mono>. It is worked out from the person&apos;s own menu, so a designer
        opened from a list page (<Mono>/pos/layouts/:id</Mono>) still lights its link.
      </P>
      <P>
        <strong>Addresses the admin never sees.</strong> On office. and ops. nginx hands some
        paths to the API before the app loads, matched as plain prefixes (<Mono>/api/</Mono>,{' '}
        <Mono>/ws</Mono>, <Mono>/webhooks/</Mono>, <Mono>/manage</Mono>, <Mono>/reservations</Mono>,{' '}
        <Mono>/widget-api</Mono>, <Mono>/order-api</Mono>, <Mono>/uploads/</Mono>,{' '}
        <Mono>/template-assets/</Mono>). The Booking widget page&apos;s old address,{' '}
        <Mono>/reservations-widget</Mono>, starts with one of them, so loading or reloading it
        showed the API&apos;s 404 (it only worked when reached by a link inside the app); it is{' '}
        <Mono>/website/reservations-widget</Mono> now. The nav test reads the prefixes from{' '}
        <Mono>scripts/nginx-office-ops.sh</Mono> and <Mono>admin/vite.config.js</Mono> and fails on
        a catalogue route under one.
      </P>
      <H3>Arranging it: two lists and one drop rule</H3>
      <P>
        The page (<Mono>admin/src/pages/NavDesigner.jsx</Mono>, redrawn 23 Dec 2026) has the first level on the left, as
        the rail has it (<Mono>keysThatFit()</Mono>, then Under More), and the section picked on the right, as its panel
        shows it, pages under pages indented. Both lists are in one <Mono>DndContext</Mono>: a section moves among the
        sections; a page goes in the section the pointer is over (<Mono>pointerWithin</Mono>), else beside the nearest
        page. <Mono>moveTo()</Mono> (<Mono>components/side-menu/sideMenuWords.js</Mono>, pure;{' '}
        <Mono>api/test/shell-side-menu-words.test.mjs</Mono>) turns a drop into the one request that makes it, never inside the item itself, and{' '}
        <Mono>moved()</Mono> shows it at once in <Mono>[&apos;nav-items&apos;]</Mono>. The changes share one mutation scope, so
        they are sent one at a time, and the server&apos;s copy is read again after the last. The menu can be of
        any depth. The API&apos;s <Mono>reparent</Mono> computes the old-siblings list (excluding
        the moved item), computes the new-siblings list under the target parent (reusing
        the same list if the parent didn't change), splices the item in at the requested
        index, persists the new <Mono>parent_id</Mono>, then re-sequences
        <Mono> sort_order</Mono> for the new-siblings list and — if the parent actually
        changed — also re-sequences the old-siblings list to close the gap left behind.
      </P>
      <H3>/api/me: nav_tree</H3>
      <P>
        <Mono>platform.js</Mono>'s <Mono>/api/me</Mono> handler fetches the tenant's active
        <Mono> nav_items</Mono>, builds the tree, and prunes it against the caller's
        effective permissions and role id (<Mono>pruneNavTree()</Mono>): a link is dropped
        if its module is disabled/unpermitted or its own id is in
        <Mono> hidden_role_ids</Mono> for the caller's role; a section is dropped only if
        every child was pruned. Platform admins bypass all of it.
        <Mono> AppShell.jsx</Mono> renders <Mono>nav_tree</Mono> directly instead of a
        hardcoded array (superseding the note about static gating in the RBAC section
        above).
      </P>
      <H3>/api/me: site_theme</H3>
      <P>
        The same handler also returns <Mono>site_theme</Mono> — the tenant's public-website
        brand colours (<Mono>tenant_site.theme.colors</Mono>), resolved with the same
        default fallbacks <Mono>head.eta</Mono> uses so every tenant gets a value even
        before touching the Website builder. Piggybacks on the existing{' '}
        <Mono>/api/me</Mono> round-trip (already fetched on every admin page load) rather
        than adding a new one. <Mono>SettingsContext.applySiteTheme()</Mono> writes it as{' '}
        <Mono>--site-primary</Mono> / <Mono>--site-accent</Mono> / etc CSS variables on{' '}
        <Mono>:root</Mono> — a namespace deliberately separate from <Mono>--primary</Mono>{' '}
        (the operator's own admin colour pick, Settings page) and <Mono>--accent</Mono> (a
        neutral hover-state grey used pervasively via <Mono>hover:bg-accent</Mono>), so
        borrowing the tenant's brand colour for admin UI (e.g. Cash-up's{' '}
        <Mono>SectionCard</Mono> header/footer bars) never repaints the app's own hover
        surfaces.
      </P>
      <H3>The look: the office, and everything else (admin/src/index.css)</H3>
      <P>
        Two looks share one stylesheet. The office (AppShell) has Counter, the design in{' '}
        <Mono>docs/OFFICE_UI.md</Mono>; the phone app, the installer and the sign-in pages keep the
        look before it (a grey page, white cards, an accent band on each card). AppShell sets{' '}
        <Mono>data-office</Mono> on <Mono>&lt;html&gt;</Mono> in a layout effect and removes it when it
        unmounts, so portals into <Mono>&lt;body&gt;</Mono> are covered and a move to{' '}
        <Mono>/mobile</Mono> drops the look. Pages write the same classes for both.
      </P>
      <DataTable
        head={['Piece', 'What it does']}
        rows={[
          ['tailwind.config.js', 'Reads the type sizes (xs to lg), the medium and semibold weights, the corners, text-primary, the words on bg-primary and the red, amber, green and emerald families from CSS variables, each with the old value as its fallback. Nothing but :root[data-office] sets them.'],
          ['--page / bg-page', 'A page\'s canvas: white in the office (the tray), grey (220 16% 95%) elsewhere.'],
          ['--ground / bg-ground', 'What the tray lies on, and what a designer (kiosk, kitchen screen, voucher, email) shows its preview on. Falls back to --page.'],
          ['--background / bg-background', 'White surfaces: cards, page title bars, windows, fields.'],
          ['.border:where(...) rule', 'Any element with the plain border class and no bg-* class gets a white background. bg-* utilities and hover:/disabled: variants still win. An element that must stay see-through over a coloured parent sets bg-transparent.'],
          ['.section-head', 'A card\'s heading row. In the office the card that holds it (.border:has(> .section-head), windows left out) is a tile: tinted, no line, no band, its heading 18 px bold; with text-xs or grid it is a row of column titles and stays small. Elsewhere: --site-accent-soft with a 2px --site-accent line. Don\'t combine it with border-b.'],
          ['lib/officeColours.js', 'officeColours(theme): the fill and the words on it, the theme colour darkened until it reads on the ground (text-primary and the focus ring), the ground, the tile and its lines. SettingsContext.applyTheme() writes them as --office-*. No React: api/test/core-office-colours.test.mjs holds the contrast rules.'],
          ['Late, due, done', '--late-*, --due-*, --done-* in index.css, drawn through the red, amber and green / emerald families. Fixed, since a group\'s own colour may be red or green.'],
          ['Figtree', 'assets/fonts/, SIL OFL (Figtree-OFL.txt beside it), latin and latin-ext files with unicode ranges. A browser fetches it only for a page that uses it; the service worker precaches both files (30 KB).'],
        ]}
      />
      <H3>The office kit (admin/src/components/kit)</H3>
      <P>
        One set of parts for every office page; the list and the rules for each are in{' '}
        <Mono>docs/OFFICE_UI.md</Mono> section 7. The per-area <Mono>shared.jsx</Mono> kits hand them on
        under their old names. The rules with no React in them (when a window may close by itself, what
        a Save says, when a question takes an answer) are in <Mono>kit/rules.js</Mono>, tested by{' '}
        <Mono>api/test/shell-kit.test.mjs</Mono>. <Mono>Ask</Mono> and <Mono>ConfirmDelete</Mono> share{' '}
        <Mono>useQuestion()</Mono>: the question&apos;s box takes the keyboard as it opens (not after a list is picked from,
        whose arrow keys may still be going), Escape in it is No, and the keyboard goes back to what asked, or to the button
        drawn again in its place (<Mono>askerAgain()</Mono>). A part&apos;s office look is written with the{' '}
        <Mono>office:</Mono> variant, since the phone app shares the parts.
      </P>
      <P>
        <Mono>scripts/check-kit.mjs</Mono> (CI&apos;s Areas job) counts each office file&apos;s hand-drawn
        controls against <Mono>scripts/kit-baseline.json</Mono>: a count may fall and never rise.{' '}
        <Mono>--lower</Mono> writes the falls down; <Mono>kit-ok: why</Mono> in a comment on the line above
        excuses one the kit has nothing for.
      </P>
      <H3>Page records: one file per area</H3>
      <P>
        Since 22 Nov 2026 every page the menu can link to is one record in its area&apos;s file,{' '}
        <Mono>shared/nav/&lt;area&gt;.js</Mono> (<Mono>export const pages = [...]</Mono>), so two
        features in different areas never edit the same list. A record is{' '}
        <Mono>{'{ path, label, menuLabel?, icon, module?, section, parent?, order, catalogOrder, keywords, description }'}</Mono>:{' '}
        <Mono>section</Mono> names a section of <Mono>shared/nav/sections.js</Mono> (label, order,
        standard description), <Mono>parent</Mono> the link it sits under, <Mono>order</Mono> its
        place among its section&apos;s (or parent&apos;s) links and <Mono>catalogOrder</Mono> its
        place in the catalogue, both spaced by 10 with ties broken by path;{' '}
        <Mono>searchOnly</Mono> marks a platform-admin page with search words only.{' '}
        <Mono>shared/nav/index.js</Mono> imports each area file by name (<Mono>shared/</Mono> runs
        in Node and in Vite, so it can&apos;t gather the folder; a new area adds its import there)
        and builds <Mono>ROUTE_CATALOG</Mono>, <Mono>DEFAULT_NAV_TREE</Mono>,{' '}
        <Mono>NAV_KEYWORDS</Mono>, <Mono>NAV_DESCRIPTIONS</Mono>, <Mono>EXTRA_SEARCH_ROUTES</Mono>{' '}
        and <Mono>NAV_SECTION_DESCRIPTIONS</Mono> in the shapes they had when written by hand;{' '}
        <Mono>api/src/routes/nav.js</Mono>, <Mono>api/src/config/defaultNav.js</Mono> and{' '}
        <Mono>shared/navSearch.js</Mono> re-export them, so every reader is unchanged.{' '}
        <Mono>shared/test/navPages.test.mjs</Mono> checks the records and that every file in the
        folder is imported. A new page still needs a migration that adds its link to menus already
        saved.
      </P>
      <H3>Deep links: a page at a venue, day or week, and tab</H3>
      <P>
        Since 22 Nov 2026 (<Mono>docs/PEPPER_FIRST.md</Mono> 4.6) a page&apos;s record can say what its
        address opens it at: <Mono>accepts</Mono>, some of <Mono>venue</Mono> (a venue id),{' '}
        <Mono>date</Mono> (YYYY-MM-DD), <Mono>week</Mono> (its Monday) and <Mono>tab</Mono>, with{' '}
        <Mono>tabs</Mono> naming the tab keys. <Mono>shared/nav/links.js</Mono> holds the rules:{' '}
        <Mono>pageLink(path, {'{ venue, date, week, tab }'})</Mono> builds the address keeping only what
        the page accepts and only values in a good shape (a uuid, a real day, a Monday, a known tab),{' '}
        <Mono>linkValues(path, params)</Mono> reads one back by the same rules, and{' '}
        <Mono>pageAccepts(path)</Mono> says what a page takes. In the admin,{' '}
        <Mono>useDeepLink(path, {'{ ready, apply }'})</Mono> (<Mono>admin/src/lib/deepLink.js</Mono>,
        beside <Mono>useLinked()</Mono> for records) reads the values when the page opens (and again
        when a link to the same page is followed while it is open), calls <Mono>apply</Mono> once as soon
        as <Mono>ready</Mono> is true (the page&apos;s venues have loaded), and takes the values out of
        the address. Only shapes are checked there: the page ignores a venue that isn&apos;t in its own
        venue list. Pepper's <Mono>open_page</Mono> builds these links with <Mono>pageLink()</Mono> (Docs, Pepper's tools). Tests: <Mono>shared/test/navLinks.test.mjs</Mono>.
      </P>
      <DataTable
        head={['Page', 'Accepts', 'Tabs']}
        rows={[
          ['/timeline', 'venue, date', ''],
          ['/bookings', 'venue, date', ''],
          ['/rota', 'venue, week', ''],
          ['/food-safety', 'venue, date, tab', 'today, deliveries, holds, cooking'],
          ['/orders', 'venue, date, tab', 'board, report, transactions'],
          ['/cash-recon', 'venue, date, week, tab', 'week, wages (a date alone opens that day)'],
        ]}
      />
      <H3>Seeding</H3>
      <P>
        <Mono>api/src/config/defaultNav.js</Mono> exports <Mono>DEFAULT_NAV_TREE</Mono> (built
        from the page records) +
        <Mono> seedDefaultNav(tx, tenantId)</Mono>, used both for brand-new tenants
        (<Mono>POST /api/platform/tenants</Mono>) and the designer's <Mono>POST
        /api/nav/reset</Mono>. Migration 091 also seeds this same tree once, directly in
        SQL, for every tenant that existed at migration time — that one-time seed is never
        re-run, so the page records are the only copy that matters going forward; a change to
        the standard menu needs a migration for menus already saved.
      </P>
      <P>
        Migration 196 (20 Oct 2026) replaced every tenant's menu with the new default tree once: it
        deletes every <Mono>nav_items</Mono> row, set <Mono>tenants.nav_style = 'sidebar'</Mono> (a column dropped by 274) and
        re-seeds each tenant from a JSON copy of <Mono>DEFAULT_NAV_TREE</Mono> through a temporary{' '}
        <Mono>pg_temp.seed_nav()</Mono> function (so launcher tiles and designer edits went). The tree has
        eleven sections grouped by job (Home, Service, Money, Health &amp; safety, Stock, People, Menus,
        Brand &amp; web, Venues, Admin, Help) and names every <Mono>ROUTE_CATALOG</Mono> route exactly once.{' '}
        <Mono>api/test/nav-default.test.mjs</Mono> fails when the migration's JSON and{' '}
        <Mono>DEFAULT_NAV_TREE</Mono> differ, when a catalogue route is missing or doubled, or when a new
        tenant's <Mono>/api/me</Mono> tree doesn't match: change both together.
      </P>
      <P>
        Migration 202 (23 Oct 2026) added the <strong>Store tech</strong> section after Venues: the old
        Till setup page's tabs became pages of their own (<Mono>/pos/tills</Mono>, <Mono>/pos/kiosks</Mono>,{' '}
        <Mono>/pos/kitchen</Mono>, <Mono>/pos/printers</Mono>, <Mono>/pos/printing</Mono>,{' '}
        <Mono>/pos/cards</Mono>, <Mono>/pos/types</Mono>, <Mono>/pos/streams</Mono>, <Mono>/pos/courses</Mono>,{' '}
        <Mono>/pos/staff</Mono>, <Mono>/pos/roles</Mono>, <Mono>/pos/receipts</Mono>, <Mono>/pos/recon</Mono>),
        each a catalogue route, with Floor plan and Menu screens beside them. Unlike 196 it edits each
        tenant's menu in place: it deletes the <Mono>/pos</Mono> link (with its Floor plan child) and the{' '}
        <Mono>/screens</Mono> link wherever they are, inserts the section after the top-level item holding{' '}
        <Mono>/venues</Mono> (else at the end), gives the new links the roles the old ones were hidden from,
        and moves a quick-access tile to Tills / Menu screens. Other Navigation changes stay; a tenant that
        already has <Mono>/pos/tills</Mono> is skipped. The nav test applies 202's change to 196's JSON and
        compares the result with <Mono>DEFAULT_NAV_TREE</Mono>.
      </P>
      <P>
        Later migrations add single links the same way (insert beside a known route, copy its{' '}
        <Mono>hidden_role_ids</Mono>, skip tenants that already have the route): 208 Kiosk reports, 211 Loyalty,
        216 Device updates, and 219 <strong>Venue hub</strong> (<Mono>/pos/hub</Mono>, just before{' '}
        <Mono>/pos/printers</Mono>, 30 Oct 2026: the hub moved off the Printers page onto its own,{' '}
        <Mono>components/pos/HubSection.jsx</Mono>). The nav test applies each of them too.
      </P>
      <P>
        Migration 241 (12 Nov 2026) adds <Mono>nav_items.description</Mono> and the nine designer
        links (see The designers&apos; own pages above), one after another so each can go after the
        one before it: every link goes straight after its anchor page&apos;s first place in a
        group&apos;s menu (same parent, hidden from the same roles, later siblings moved down one),
        or after a fallback anchor when the group took the first one out (Screen playlists after
        the board designer, else after Menu screens). A group with neither anchor gets no link,
        and a group that already has the page keeps its menu as it is, so running it twice adds
        nothing. The nav test runs it on a rebuilt pre-241 menu and checks the places, the roles
        and the second run.
      </P>
      <H3>Launcher mode retired (migration 274)</H3>
      <P>
        Until Pepper-first step 2d a group could replace the menu with a tile screen at{' '}
        <Mono>/launcher</Mono> (<Mono>tenants.nav_style</Mono> <Mono>launcher</Mono>, tiles from{' '}
        <Mono>nav_items.show_in_launcher</Mono> in <Mono>launcher_sort_order</Mono>, each viewer&apos;s order and
        hidden tiles in local storage, the designer&apos;s Sidebar / Launcher switch, <Mono>PATCH /api/nav/style</Mono>,{' '}
        <Mono>/api/me</Mono>&apos;s <Mono>launcher_tiles</Mono>). All of it is gone: the menu is the only one and
        each person&apos;s pins on Home are their shortcuts. Migration 274 gave each active member of a group that was
        in launcher mode, with no pins yet, the group&apos;s tiles as pins (in the tiles&apos; order, each page once, at
        most 12; <Mono>GET /api/pins</Mono> leaves out any the person&apos;s menu doesn&apos;t hold), then dropped the
        three columns and their index. Tests: <Mono>api/test/home-pins.test.mjs</Mono> (274 on real rows),{' '}
        <Mono>api/test/nav-default.test.mjs</Mono> (241&apos;s and 243&apos;s SQL replayed without the dropped column).
      </P>
    </section>
  )
}
