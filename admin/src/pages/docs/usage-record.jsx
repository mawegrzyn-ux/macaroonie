// src/pages/docs/usage-record.jsx
// The Docs page's "Usage record" section (migration 270, Pepper-first step 0a).
// Docs.jsx gathers every file in this folder (except parts.jsx) by order, then id.
import { H2, H3, P, Mono, DataTable, InfoBox } from './parts.jsx'

export const id = 'usage-record'
export const label = 'Usage record'
export const order = 235

export function Section() {
  return (
    <section id="usage-record" data-doc="">
      <H2>Usage record</H2>
      <P>
        Pages opened in the admin and searches in the menu box (the ask bar), with whether a search was
        handed to Pepper and what it opened, and since step 7d Home&apos;s suggestions shown, opened, pinned and
        dismissed (kind <Mono>suggestion</Mono>, columns <Mono>rule</Mono> and <Mono>act</Mono>, migration 284):
        the record step 0 of the Pepper-first plan asks for
        (<Mono>reports/AI first back office strategy.md</Mono>, "0. Prove and instrument"). One table,
        <Mono> usage_events</Mono> (migration 270, RLS enabled and forced), kept 90 days.
      </P>
      <H3>Writing it</H3>
      <DataTable
        head={['Part', 'What it does']}
        rows={[
          ['admin/src/lib/usage.js', 'recordUse() queues an event stamped with the group picked when it is recorded (getSelectedTenant()); flush() sends up to 50 every 15 s, when the queue fills and when the tab is hidden or closed (fetch with keepalive): the batch is split by that stamp, one POST /api/usage/events per group with that group\'s own X-Tenant-Id (Promise.allSettled), the stamp taken out of the body. Since 12 Dec 2026: a group switch sets the new group and then reloads, and the reload\'s last send used to read the new group, filing the old group\'s last pages under it. A failed batch is dropped; nothing waits on it.'],
          ['usePageUse()', 'In AppShell and MobileShell: one page event per change of location.pathname (never the query string); lends the queue the Auth0 token getter. Also keeps pagesThisTab(): the last TAB_PAGES 20 paths opened in this tab, newest first, each once (a repeat moves to the front), in memory only, never in browser storage (the search window\'s Recent chips).'],
          ['useSearchUse()', 'In the ask bar (components/layout/AskBar.jsx, on Home and over any page): typed(q, n) as the box changes, askedPepper() when the words are handed to Pepper (Enter with no row lit, Ask, the Ask Pepper row, an ask under the bar), picked(kind, route) when a page (menu) or a saved report (report) is opened from the bar. One row per search: ended by a pick, a hand-over (the box empties), an emptied box, new words after a hand-over, or the tab hidden. A search of one letter that went nowhere is not sent. Since step 2c nothing records picked pepper: what Pepper\'s answer then opened is not joined to the search.'],
          ['recordUse({ kind: \'suggestion\', rule, act, path })', 'Home\'s suggestions (components/home/Suggestions.jsx, step 7d, migration 284): act shown (once per suggestion while Home is open, the first three below 1024 px), opened, pinned or dismissed; rule one of the RULES keys in services/suggestions.js. usageRow() drops an unknown rule or act; the path is cleaned like a page\'s.'],
          ['api/src/routes/usage.js', 'POST /api/usage/events { events } (requireAuth, any member of the group, at most 50, 120 batches a minute): 204. Each event is cleaned by usageRow(): an odd one is dropped, never refused. GET /api/usage/recent: below.'],
          ['api/src/services/usageRecord.js', 'usagePath(): the path only, each part that is a uuid, a number or a long key as :id, letters, digits and / _ : . ~ - only, 200 characters. usageRow(), recordUsage(), cleanUpUsage() (the hourly ai-cleanup job, KEEP_DAYS 90), recentPaths() (below).'],
        ]}
      />
      <H3>Reading it back to the person: Recent pages (12 Dec 2026)</H3>
      <DataTable
        head={['Part', 'What it does']}
        rows={[
          ['GET /api/usage/recent', 'requireAuth like POST /events, 120 a minute, sharedDevice FREE (a read changes nothing); 400 Choose a restaurant group first with no group. Answers { paths }: recentPaths(req.tenantId, req.user.sub), the caller\'s own record only. Paths only: the browser names them from the person\'s menu.'],
          ['recentPaths(tenantId, sub)', 'In services/usageRecord.js: withTenant, filtering tenant_id and user_sub itself, kind page, the last RECENT_DAYS 30 days; without /, /mobile, /mobile/... and any path holding :id (an address with an id can\'t be opened again from the record); GROUP BY path, ORDER BY max(at) DESC, path, LIMIT RECENT_MAX 20. The index usage_events_person (tenant_id, user_sub, at) covers it. [] with no group or no sub.'],
          ['recentPages() and RECENT_SHOWN', 'In shared/navSearch.js: this tab\'s pages (pagesThisTab()) before the server\'s, each route once, the page open now and / dropped, exact routes of the person\'s menu links only, named from them, at most RECENT_SHOWN 5. The search window\'s Recent chips (components/layout/AskBar.jsx; Docs, Home, pins and the ask bar).'],
          ['Shared devices', 'The browser never asks while the device is marked shared (useSharedDevice().device): there a read passes as the signed-in account, whose record holds its pages from every device. The server doesn\'t refuse the read itself (outstanding 194).'],
        ]}
      />
      <H3>Reading it: four report subjects</H3>
      <P>
        In <Mono>api/src/reports/catalogue/usage.js</Mono>, area Your group. Decision 8 of the strategy: the
        record of what a person opens stays theirs, and Pepper does not rank people.
      </P>
      <DataTable
        head={['Subject', 'Who', 'What']}
        rows={[
          ['usage.mine (My pages and searches)', 'No module: anyone who can use reports', 'Its rule is {t}.user_sub = {me}: only the person running it, the words typed included (pii, so a schedule to outsiders leaves them out).'],
          ['usage.pages (Pages opened)', 'View on nav_designer', 'Times opened, pages, days; no person, no words.'],
          ['usage.searches (Menu searches)', 'View on nav_designer', 'Searches, handed to Pepper and their share, opened something and its share, Pepper picks opened, no menu match; no person, no words.'],
          ['usage.suggestions (Home suggestions)', 'View on nav_designer', 'Shown, opened, pinned, dismissed and their shares of shown (Tap-through is opened / shown), by rule (Why it was suggested), what happened and page; no person. The measure of step 7.'],
        ]}
      />
      <P>
        <Mono>{'{me}'}</Mono> is a template the report compiler (<Mono>compile.js</Mono>, <Mono>Statement.me()</Mono>) turns
        into a parameter holding <Mono>env.userKey</Mono>, the auth0 sub of the person the run is for
        (<Mono>ctx.userKey</Mono> in <Mono>runReport()</Mono>): '' when there is none, which matches no row. The catalogue
        allows it only in a subject's <Mono>where</Mono>, and nothing can link to a subject whose rule reads more than
        <Mono> {'{t}'}</Mono>, so the rows can't be reached another way. A data link runs as the person who made it, and a
        schedule as its owner, so either shows that person's own record.
      </P>
      <InfoBox type="info">
        A guest's erasure (<Mono>eraseFromAi()</Mono>) deletes menu searches whose words name them.
        Fixture: <Mono>api/test/support/fixtures/shell.mjs</Mono>; tests: <Mono>api/test/usage-record.test.mjs</Mono>.
      </InfoBox>
    </section>
  )
}
