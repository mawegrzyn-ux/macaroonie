// src/pages/docs/home.jsx
// The Docs page's "Home, pins and the ask bar" section. Docs.jsx gathers every file in this
// folder (except parts.jsx) and shows them by order, then id.
import { H2, H3, P, Mono, DataTable, InfoBox } from './parts.jsx'

export const id = 'home'
export const label = 'Home, pins and the ask bar'
export const order = 345

export function Section() {
  return (
    <section id="home" data-doc="">
      <H2>Home, pins and the ask bar</H2>
      <P>
        Step 2 of the Pepper-first back office (<Mono>reports/AI first back office strategy.md</Mono>, &ldquo;One
        home and the ask bar&rdquo;; <Mono>docs/PEPPER_FIRST.md</Mono> 4.1 to 4.4). Decision 8 holds throughout: a
        person&apos;s pins are theirs, and nothing on Home ranks or scores a person.
      </P>
      <H3>Home at / (migration 273)</H3>
      <P>
        <Mono>admin/src/pages/Home.jsx</Mono> (the index route in <Mono>admin/src/routes/shell.jsx</Mono>), for every
        group and role (decision 2: it is the Today feed and a search bar, not a chat; a full-screen conversation is
        never a landing page). From the top (since 23 Nov 2026): the greeting with <Mono>Glance</Mono>{' '}
        (<Mono>today-greeting</Mono>), the ask bar in a tinted card (<Mono>home-ask</Mono>; the inline input is taller with an
        accent border), pins (<Mono>home-pins</Mono>), the feed&apos;s <Mono>TaskBoard</Mono> with its <Mono>FormSheet</Mono>, and{' '}
        <Mono>WeekAhead</Mono>, all from <Mono>GET /api/ops/today</Mono> as the Today page drew them (see Today, the
        ops front door); step 5 adds For review below. Its page record is <Mono>/</Mono> in{' '}
        <Mono>shared/nav/shell.js</Mono> (Home, icon <Mono>Home</Mono>, no module: the only page without one), first
        in the Home section. The Overview&apos;s tiles moved to <Mono>/overview</Mono> (its record in{' '}
        <Mono>shared/nav/dashboards.js</Mono>, the route in <Mono>admin/src/routes/dashboards.jsx</Mono>), and{' '}
        <Mono>/today</Mono> is a redirect to <Mono>/</Mono>. Task notices open <Mono>/</Mono> (the phone app&apos;s
        host and the Office app send it to <Mono>/mobile/today</Mono>: <Mono>push-sw.js</Mono>,{' '}
        <Mono>noticeUrl()</Mono> in <Mono>office-app/links.js</Mono>).
      </P>
      <P>
        Migration 273 on saved menus: the <Mono>/</Mono> link becomes <Mono>/overview</Mono> (only where{' '}
        <Mono>/overview</Mono> isn&apos;t there yet, so a second run changes nothing); the <Mono>/today</Mono> link
        becomes <Mono>/</Mono>, named Home with the Home icon where the group hadn&apos;t renamed it, with no module and
        no hidden roles; Home goes first among its siblings; a menu without Today gets a Home link first in the
        Overview&apos;s section (or at the top). Tests: <Mono>api/test/nav-default.test.mjs</Mono> (the migrations&apos;
        tree against <Mono>DEFAULT_NAV_TREE</Mono>, 273 on real rows) and <Mono>api/test/ops-today.test.mjs</Mono>{' '}
        (Home in a custom role&apos;s menu that has no Overview).
      </P>
      <P>
        The phone app (<Mono>/mobile</Mono>) keeps its own hub and Today page for now.
      </P>
      <H3>The ask bar (step 2c)</H3>
      <P>
        <Mono>admin/src/components/layout/AskBar.jsx</Mono> (it replaced the sidebar&apos;s <Mono>NavSearch.jsx</Mono>).
        The results come from the browser, never the model: pages from <Mono>searchNavTree()</Mono> over the
        person&apos;s own <Mono>nav_tree</Mono> plus the platform pages for platform admins (<Mono>searchTreeOf()</Mono>),
        at most <Mono>PAGES_SHOWN</Mono> 8, then saved reports (<Mono>useReportMatches()</Mono>: GET /api/reports from two
        letters, <Mono>searchReports()</Mono>), then an Ask Pepper row when the person can chat. Rows: <Mono>ask-result</Mono>{' '}
        (<Mono>data-route</Mono>, <Mono>ask-result-label</Mono>, <Mono>ask-result-place</Mono>), <Mono>ask-report</Mono>{' '}
        (<Mono>data-id</Mono>), <Mono>ask-pepper</Mono>, <Mono>ask-none</Mono>; the box <Mono>ask-input</Mono> (a combobox
        with <Mono>aria-activedescendant</Mono>), <Mono>ask-clear</Mono>, <Mono>ask-pepper-button</Mono>. Arrow keys move
        the lit row; Enter opens it, with none lit hands the words to Pepper (without Pepper: opens the first result);
        Escape clears, and on an empty box closes the window.
      </P>
      <P>
        <Mono>AppShell.jsx</Mono> lends the bar <Mono>AskContext</Mono>: <Mono>openBar()</Mono> focuses the bar on Home when
        one is registered (<Mono>registerInline()</Mono>, the <Mono>inline</Mono> bar) and otherwise opens{' '}
        <Mono>AskOverlay</Mono> (<Mono>ask-overlay</Mono>, closed by a pick, Escape, a tap outside or a page change);{' '}
        <Mono>askPepper(words)</Mono> sets <Mono>pepperAsk</Mono> <Mono>{'{ text, id }'}</Mono> and opens the drawer, whose{' '}
        <Mono>ask</Mono> goes into the remembered chat (a new one when none is remembered), as on the phone&apos;s Pepper page;{' '}
        <Mono>ChatView</Mono>&apos;s <Mono>ask</Mono> sends each ask once (it remembers the last ask object, so a second ask
        into the same open chat still sends) and waits while a turn is running.
        Opened by the sidebar&apos;s Search or ask (<Mono>ask-open</Mono>, with a Ctrl K hint off touch screens), the
        collapsed rail&apos;s and the touch rail&apos;s search buttons (<Mono>ask-open-rail</Mono>,{' '}
        <Mono>ask-open-touch</Mono>), and <Mono>isAskShortcut()</Mono>: Ctrl or Cmd+K, or / outside a box, never inside a
        rich text editor or an open window (<Mono>role=&quot;dialog&quot;</Mono>). On Home the bar has asks to tap for the
        day (<Mono>dayAsks()</Mono> in <Mono>Home.jsx</Mono> from the feed&apos;s areas: <Mono>ask-suggestions</Mono>,{' '}
        <Mono>ask-suggestion</Mono>).
      </P>
      <P>
        The usage record: the bar calls <Mono>useSearchUse()</Mono> (typed, askedPepper, picked menu or report), as the
        sidebar box did. Pepper&apos;s own menu search (<Mono>POST /api/ai/nav-search</Mono>, <Mono>routes/navAi.js</Mono>,
        the <Mono>nav_search</Mono> use) was removed: the chat&apos;s <Mono>open_page</Mono> finds pages with the same
        matcher.
      </P>
      <H3>Recent pages in the search window (12 Dec 2026, no migration)</H3>
      <P>
        The window&apos;s empty state (<Mono>AskOverlay</Mono>, never the <Mono>inline</Mono> bar on Home, never on a shared
        device): <Mono>useRecentPages(tree, enabled)</Mono> in <Mono>AskBar.jsx</Mono>, enabled only while the box is empty,
        the bar is not inline and <Mono>useSharedDevice().device</Mono> is not set, so a shared device makes no request.
        It reads <Mono>GET /api/usage/recent</Mono> (query <Mono>[&apos;usage-recent&apos;]</Mono>, staleTime 30 s, no
        retry; see Usage record) and <Mono>pagesThisTab()</Mono> (<Mono>lib/usage.js</Mono>: the last{' '}
        <Mono>TAB_PAGES</Mono> 20 paths opened in this tab, newest first, each once, kept in memory, so the page just
        left shows before the server&apos;s record, which can be a batch behind), and merges them with{' '}
        <Mono>recentPages({'{ tab, server, links, current }'})</Mono> (<Mono>shared/navSearch.js</Mono>): this
        tab&apos;s first, each route once (query, hash and a trailing slash ignored), the page open now and{' '}
        <Mono>/</Mono> dropped, only exact routes of <Mono>links</Mono>, at most <Mono>RECENT_SHOWN</Mono> 5, each{' '}
        <Mono>{'{ route, label, icon }'}</Mono> from its link. <Mono>links</Mono> is <Mono>menuLinks(searchTreeOf(me))</Mono>{' '}
        (<Mono>components/home/Pins.jsx</Mono>): the group&apos;s own names and the platform pages for platform admins,
        filtered in the browser because the server&apos;s menu (<Mono>navTreeFor()</Mono>) never holds them.
      </P>
      <P>
        The chips are rows of kind <Mono>recent</Mono> under a Recent heading (<Mono>ask-recent</Mono>, one{' '}
        <Mono>ask-recent-page</Mono> <Mono>data-route</Mono> each; 48 px high, <Mono>touch-manipulation</Mono>, the
        page&apos;s icon and name, wrapping). The arrow keys move through them; Enter on an empty box opens the one lit and
        with none lit does nothing (it never falls through to the first row or to Pepper). The mouse lights a chip only
        on a move that moved (<Mono>onMouseMove</Mono> with <Mono>movementX</Mono> or <Mono>movementY</Mono>,{' '}
        <Mono>movedOver()</Mono>): the window opens in the same place, so a chip is often drawn under a pointer left
        resting there, and the browser sends it <Mono>mouseenter</Mono> with no hand on the mouse, which lit it and sent
        Ctrl K, Down, Enter to the second chip. The result rows follow the same rule (13 Dec 2026): typing redraws them
        under a resting pointer, which lit the second row and sent Enter to that page instead of to Pepper. Chips and
        rows have no hover shade: what looks lit is the one Enter opens, never a pointer at rest. The first letter typed
        replaces them with the results. With nothing to show nothing is drawn. The box&apos;s{' '}
        <Mono>aria-expanded</Mono> is true while chips show and <Mono>aria-controls</Mono> names{' '}
        <Mono>ask-recent</Mono> while the box is empty. A chip opened is a page opened (<Mono>usePageUse()</Mono>), never
        a search: <Mono>searchUse.picked()</Mono> is skipped. Nothing is stored anywhere new: no table, no browser
        storage; the tab&apos;s list clears on a reload, which a group switch does.
      </P>
      <H3>Nav cards in Pepper&apos;s chat</H3>
      <P>
        In the staff chat <Mono>open_page</Mono>&apos;s result carries <Mono>nav_card</Mono>: one entry per page offered,{' '}
        <Mono>{'{ page, standard, section, icon, link, opens_at }'}</Mono> (page is the name in the person&apos;s own menu and{' '}
        <Mono>standard</Mono> the page-list name when it differs; section is where the page sits in their menu, or Not in
        your menu for a page they can open that their menu leaves out;{' '}
        <Mono>opens_at</Mono> the venue, day, week and tab its link was built with by <Mono>pageLink()</Mono>). The
        tool&apos;s <Mono>display()</Mono> turns it into a <Mono>{'{ type: \'nav\', pages }'}</Mono> item, keeping only links
        into the app; <Mono>chat.js</Mono> streams it as a card and rebuilds it from the stored result in{' '}
        <Mono>displayItems()</Mono>, like the form card. <Mono>ChatView</Mono>&apos;s <Mono>NavCard</Mono> draws it
        (<Mono>chat-nav-card</Mono>, <Mono>chat-nav-page</Mono> <Mono>data-link</Mono>, <Mono>chat-nav-name</Mono>,{' '}
        <Mono>chat-nav-section</Mono>, <Mono>chat-nav-at</Mono>, <Mono>chat-nav-open</Mono> through <Mono>Go</Mono>, so the
        phone&apos;s <Mono>linkFor</Mono> applies). Over the staff connector there is no card: the result has the full
        office <Mono>url</Mono> as before. Tests: <Mono>api/test/open-page.test.mjs</Mono>.
      </P>
      <H3>Pins (migration 272)</H3>
      <P>
        Each person&apos;s own shortcuts, kept on the server so they follow the person to any device. Table{' '}
        <Mono>home_pins</Mono> (RLS enabled and forced): <Mono>user_sub</Mono>, <Mono>sort_order</Mono>,{' '}
        <Mono>path</Mono> (a page of the person&apos;s own menu), <Mono>venue_id</Mono> (venues, set to null when the
        venue goes), <Mono>tab</Mono>, <Mono>label</Mono> (the person&apos;s own name for it, 40 characters at most).
        They replaced the Overview&apos;s Quick access picker, which kept its list in each browser
        (<Mono>maca_dashboard_shortcuts</Mono>, gone with its fixed <Mono>SHORTCUT_OPTIONS</Mono> list).
      </P>
      <DataTable
        head={['Route', 'What it does']}
        rows={[
          ['GET /api/pins', 'The person\'s pins in their order, { pins: [{ path, venue_id, tab, label }], max: 12 }. A pin whose page has left the person\'s menu (navTreeFor(), the tree /api/me sends) is not sent. Open to everyone signed in to a group.'],
          ['PUT /api/pins', '{ pins: [...] } replaces the whole list (rule 13), at most MAX_PINS 12. A path not in the person\'s menu is refused (400), a venue not the group\'s (404). A venue or tab the page\'s address does not accept (pageAccepts(), shared/nav/links.js) is dropped, a tab not one of the page\'s too; the same page at the same venue and tab twice is kept once. Returns the saved list as GET does.'],
        ]}
      />
      <P>
        Admin: <Mono>components/home/Pins.jsx</Mono>: <Mono>PinStrip</Mono> (chips that open{' '}
        <Mono>pageLink(path, {'{ venue, tab }'})</Mono>, <Mono>pin</Mono> <Mono>data-path</Mono>,{' '}
        <Mono>pin-where</Mono>, <Mono>pins-edit</Mono>), <Mono>usePins()</Mono> (the <Mono>['pins']</Mono> query and
        the save, which puts the reply into the query), <Mono>menuLinks(tree)</Mono> (the person&apos;s menu links,
        once each) and the editor (<Mono>pins-editor</Mono>, <Mono>pins-row</Mono>, <Mono>pins-grip</Mono> for
        @dnd-kit with pointer, touch and keyboard sensors, <Mono>pins-label</Mono>, <Mono>pins-venue</Mono>,{' '}
        <Mono>pins-tab</Mono>, <Mono>pins-remove</Mono>, <Mono>pins-find</Mono> with the menu search&apos;s own matcher,{' '}
        <Mono>pins-add</Mono>, <Mono>pins-count</Mono>, <Mono>pins-full</Mono>, <Mono>pins-save</Mono>). Nothing is
        saved until Save. The Overview&apos;s <Mono>quick_access</Mono> tile (now named Your pins) draws the same strip.
      </P>
      <InfoBox type="info">
        Tests: <Mono>api/test/home-pins.test.mjs</Mono>; the fixtures (<Mono>support/fixtures/shell.mjs</Mono>) save two
        pins, one at a venue, so the cross-tenant sweep replays the save as the other group.
      </InfoBox>
      <H3>Suggestions (step 7a, migration 282)</H3>
      <P>
        Up to <Mono>MAX_SUGGESTIONS</Mono> 4 after the pins, sent with the feed as <Mono>suggestions</Mono> on{' '}
        <Mono>GET /api/ops/today</Mono> (not by <Mono>opsToday()</Mono> itself, so the notices sweep and Pepper don&apos;t pay
        for them). <Mono>api/src/services/suggestions.js</Mono>: <Mono>gatherFacts(req, ctx, venue, now)</Mono> runs beside the
        feed (the person&apos;s menu from <Mono>navTreeFor()</Mono>, pins, dismissals, their own <Mono>usage_events</Mono>{' '}
        pages grouped by day and hour at the venue, their own <Mono>report_runs</Mono> of kind run or export, the team
        suggestions for their role); then <Mono>suggestionsFor(facts, feed, levels)</Mono> runs <Mono>RULES</Mono> over the
        facts and the feed&apos;s <Mono>tasks</Mono>, <Mono>aside</Mono> and <Mono>gaps</Mono>. A failure gathering the facts
        is logged and gives no suggestions, never a failed feed. No model call.
      </P>
      <DataTable
        head={['Rule', 'Finds', 'Reason']}
        rows={[
          ['due', 'Pages the feed\'s late tasks and skipped (aside) tasks point at: TASK_PAGES by area, KIND_TABS for holds, cooking and wages. Score: late x 2 + skipped.', 'N tasks late here, N tasks skipped today'],
          ['team', 'team_suggestions for the person\'s role (effectiveRoleId()), newest first (step 7b).', 'Suggested by <by_label>: <note>'],
          ['setup', 'The feed\'s gaps (food_safety source: no active fridges, or fridges with no active check times; since inventory phase 6b the stock and costing gaps: no storage areas, best sellers with no recipe, items in recipes with no price) where the person has Manage on the gap\'s module (levels from HOME_MODULES), the gap\'s path matched against their menu.', 'No fridges set up at <venue> yet'],
          ['habit', 'A page opened within HABIT.hoursEitherSide 1 of this hour on HABIT.minDays 3 of the last HABIT.weeks 6 same weekdays (today not counted).', 'You open this most <weekday>s around now'],
          ['often', 'A page opened on OFTEN.minDays 5 of the last OFTEN.days 14 days (today not counted).', 'You open this most days'],
          ['weekly_report', 'A saved report or starter the person ran in WEEKLY.minWeeks 3 of the last WEEKLY.weeks 4 weeks (Monday to Sunday, this one included), still in their GET /api/reports list (asked only when one qualifies). Opens /reports/<ref>.', 'You run this most weeks'],
        ]}
      />
      <P>
        <Mono>suggest(facts)</Mono> ranks by the rule&apos;s place in <Mono>RULES</Mono>, then its score, then the label; keeps
        a page once (by path and tab) and a key once; drops a page not in the person&apos;s menu, Home, <Mono>/mobile</Mono>,
        a pinned path and a dismissed key; and gives each <Mono>{'{ key, rule, path, link, label, icon, reason, pin }'}</Mono>:{' '}
        <Mono>link</Mono> is <Mono>pageLink(path, {'{ venue, tab }'})</Mono> with Home&apos;s venue (a team suggestion&apos;s own
        venue first), <Mono>pin</Mono> what a pin of it would hold (null for a report). Keys: the page and tab
        (<Mono>/food-safety#holds</Mono>, whichever rule found it), <Mono>report:&lt;ref&gt;</Mono>,{' '}
        <Mono>setup:&lt;gap&gt;</Mono>, <Mono>team:&lt;id&gt;</Mono>.
      </P>
      <P>
        <Mono>POST /api/suggestions/hide</Mono> <Mono>{'{ key }'}</Mono> (<Mono>routes/suggestions.js</Mono>, anyone signed in,
        free on a shared device like the usage record): a row in <Mono>home_suggestion_hides</Mono> (RLS forced; tenant,{' '}
        <Mono>user_sub</Mono>, <Mono>key</Mono>, <Mono>hidden_until</Mono>) for <Mono>HIDE_DAYS</Mono> 14, null (for good)
        for a <Mono>team:</Mono> key; 422 for a key of another shape. <Mono>cleanUpUsage()</Mono> (hourly) deletes rows past
        their time. Admin: <Mono>components/home/Suggestions.jsx</Mono> in Home&apos;s pins card (<Mono>suggestions</Mono>,{' '}
        <Mono>suggestion</Mono> <Mono>data-key</Mono> <Mono>data-rule</Mono>, <Mono>suggestion-open</Mono>,{' '}
        <Mono>suggestion-reason</Mono>, <Mono>suggestion-pin</Mono> (the whole list through <Mono>usePins()</Mono>),{' '}
        <Mono>suggestion-dismiss</Mono>); the fourth is hidden below 1024 px (<Mono>max-lg:hidden</Mono>); a dismissed or
        pinned one leaves the cached feed at once (<Mono>dropSuggestion()</Mono> in <Mono>Home.jsx</Mono>).
      </P>
      <H3>The Team signal (step 7b, migration 283)</H3>
      <P>
        <Mono>team_suggestions</Mono> (RLS forced): <Mono>role_id</Mono> (tenant_roles, cascade), <Mono>path</Mono>,{' '}
        <Mono>venue_id</Mono> (set null when the venue goes), <Mono>tab</Mono>, <Mono>note</Mono> (140),{' '}
        <Mono>by_sub</Mono>, <Mono>by_label</Mono> (the maker&apos;s name, or their role&apos;s label, as they chose); one per
        role, page, venue and tab. Navigation (<Mono>nav_designer</Mono>) governs it, as it governs the menu everyone sees.
      </P>
      <DataTable
        head={['Route', 'What it does']}
        rows={[
          ['GET /api/suggestions/team', 'View on Navigation: the group\'s team suggestions with role_label, the page\'s label, venue_name; can_manage.'],
          ['POST /api/suggestions/team', 'Manage on Navigation. { role_id, path, venue_id?, tab?, note?, sign_as: name | role }. The page must be in the maker\'s menu (not /: 400); venue and tab through cleanPin() (dropped where the page doesn\'t take them); a role or venue not the group\'s is 404; the same again 409; a note over 140 is 422. 201 with the row.'],
          ['DELETE /api/suggestions/team/:suggestionId', 'Manage on Navigation. 204, and its team:<id> dismissals go with it; 404 for an id not the group\'s.'],
        ]}
      />
      <P>
        Admin: <Mono>components/home/TeamSuggestions.jsx</Mono>: <Mono>TeamSuggestionsCard</Mono> on the Navigation designer
        (<Mono>team-suggestions</Mono>, <Mono>team-suggestion</Mono>, <Mono>team-suggest-add</Mono>, remove with an inline
        confirm <Mono>team-suggestion-remove</Mono> / <Mono>-remove-yes</Mono>), <Mono>SuggestForm</Mono> portalled
        (<Mono>team-suggest-form</Mono>, <Mono>-page</Mono>, <Mono>-venue</Mono>, <Mono>-tab</Mono>, <Mono>-role</Mono>,{' '}
        <Mono>-note</Mono>, <Mono>-sign-name</Mono> / <Mono>-sign-role</Mono>, <Mono>-save</Mono>), also opened from a pin&apos;s
        row in the pins editor (<Mono>pins-suggest</Mono>, for <Mono>useCanSuggest()</Mono>). Fixture: a dismissal and a team
        suggestion to the viewer role in <Mono>support/fixtures/shell.mjs</Mono> (<Mono>kinds</Mono>:{' '}
        <Mono>suggestionId</Mono>). Report decisions: both tables are out, with <Mono>home_pins</Mono> (layouts with nothing
        to count).
      </P>
      <H3>Your sites (step 7c)</H3>
      <P>
        <Mono>GET /api/ops/sites</Mono> (Manage on Venues, the level the report subjects on the task record ask):{' '}
        <Mono>sitesFor(tenantId)</Mono> in <Mono>api/src/services/sites.js</Mono>. Two queries: the group&apos;s active
        venues, and one grouped read of <Mono>ops_task_days</Mono> (the feed&apos;s record the notices sweep keeps every five
        minutes as the group&apos;s owner) from seven days before the earliest venue&apos;s today. No feed is worked out, no
        route is called, nothing is cached. Per venue, its own today and Monday (its time zone):
      </P>
      <DataTable
        head={['Count', 'Rows of the venue\'s today', 'Weight']}
        rows={[
          ['late', 'late_at set, not finished, not skipped, not a corrective action', '3'],
          ['out_of_range', 'kind corrective_action, not finished, not skipped', '3'],
          ['cash_up', 'kind cash_up, not finished, not skipped', '2'],
          ['offline', 'kind screen_offline or device_offline, not finished, not skipped', '2'],
          ['skipped', 'skipped', '1'],
        ]}
      />
      <P>
        <Mono>rankSites()</Mono>: score (<Mono>WEIGHTS</Mono>) high first, then the lower share done in time today, then the
        name; <Mono>siteReasons()</Mono> the chips. <Mono>completion(rows)</Mono>: due = finished, went late or skipped;
        in window = finished, not skipped, and before it went late (as <Mono>today.tasks</Mono>&apos; Finished in time);
        share = in window / due, null with none due. The answer: <Mono>{'{ sites: [{ venue_id, name, date, counts, score, reasons, today, week, recorded, seen_at }], today, week }'}</Mono>,
        never a person. Admin: <Mono>components/home/Sites.jsx</Mono>, first on Home for Manage on Venues with more than
        one venue (<Mono>home-sites</Mono>, <Mono>sites-group</Mono>, <Mono>site</Mono> <Mono>data-venue</Mono>{' '}
        <Mono>data-rank</Mono>, <Mono>site-name</Mono>, <Mono>site-reason</Mono>, <Mono>site-today</Mono>,{' '}
        <Mono>site-week</Mono>); a tap is <Mono>pickSite()</Mono> (Home&apos;s venue, scrolled to the top).
      </P>
      <InfoBox type="info">
        Tests: <Mono>api/test/home-suggestions.test.mjs</Mono> (each rule on fixed dates, the ranking and filter, the
        feed, dismiss, the team suggestion&apos;s permissions and another group&apos;s ids, the usage kinds),{' '}
        <Mono>api/test/home-sites.test.mjs</Mono> (the ranking and completion maths across time zones and weeks, the
        route&apos;s permission and group).
      </InfoBox>
    </section>
  )
}
