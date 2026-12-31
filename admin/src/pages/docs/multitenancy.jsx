// src/pages/docs/multitenancy.jsx
// The Docs page's "Multitenancy & RLS" section. Docs.jsx gathers every file in this
// folder (except parts.jsx) and shows them by order, then id.
import { H2, H3, P, Mono, Code, DataTable, InfoBox } from './parts.jsx'

export const id = 'multitenancy'
export const label = 'Multitenancy & RLS'
export const order = 50

// ── MULTITENANCY ────────────────────────────────
export function Section() {
  return (
    <section id="multitenancy" data-doc="">
      <H2>Multitenancy &amp; RLS</H2>
      <P>
        Every tenant table has a <Mono>tenant_id uuid</Mono> column, row-level security enabled{' '}
        <strong>and forced</strong> (migration 176), and one policy:
      </P>
      <Code>{`USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid
       OR current_setting('app.bypass_rls', true) = 'on')`}</Code>
      <P>
        The app&apos;s database role owns the tables, and a table&apos;s owner isn&apos;t held to RLS
        unless the table forces it: before 176 the policies stopped nothing. Now a query sees only the
        rows of its transaction&apos;s tenant, or every row in <strong>system mode</strong>, and a
        query with neither (one on the bare <Mono>sql</Mono> pool) sees no tenant rows and can&apos;t
        write one. <Mono>NULLIF</Mono> is there because a pooled connection that had the setting in an
        earlier transaction returns <Mono>&apos;&apos;</Mono>, not NULL. Superusers skip RLS even when
        forced: production connects as <Mono>macaroonie_user</Mono> (not a superuser, owner of the
        tables), and the tests and CI run as a role that isn&apos;t one either.
      </P>
      <DataTable
        head={['Helper (config/db.js)', 'Use it for']}
        rows={[
          ['withTenant(tenantId, fn)', 'Everything that knows its tenant (every admin route, req.tenantId): a transaction with app.tenant_id set (set_config(..., true), so it ends with the transaction).'],
          ['tenantSql(tenantId)`...`', 'One statement in a tenant\'s transaction, as a tagged template (same as withTenant(tenantId, tx => tx`...`)).'],
          ['systemSql / withSystem(fn)', 'A second, small pool (5 connections) whose connections start in system mode (app.bypass_rls = \'on\' as a connection startup parameter). Only for work that crosses tenants on purpose: finding the tenant from a token, slug, device, push address or id (public pages, widget, ordering, MCP, access tokens, devices, webhooks, memberships in auth.js); background jobs and sweeps; the platform pages. A system query still filters tenant_id where it can.'],
          ['sql', 'The main pool. No tenant rows: only for global tables (platform_admins, platform_secrets, platform_interest, backlog_items) or inside withTenant().'],
          ['STATEMENT_MS', 'Five minutes, the longest one statement may take on any of the pools (statement_timeout, set as each connection starts): Postgres goes on with a statement after the request that asked for it is gone. withReport() sets its own, shorter limit; work that needs longer sets one in its transaction (SET LOCAL statement_timeout).'],
        ]}
      />
      <Code>{`// A route: the caller's tenant
const rows = await withTenant(req.tenantId, tx =>
  tx\`SELECT * FROM venues WHERE id = \${venueId} AND tenant_id = \${req.tenantId}\`
)

// Finding the tenant first (a push address, a slug): system mode
const [link] = await systemSql\`SELECT tenant_id, venue_id FROM gloriafood_venue_links WHERE push_token = \${token}\`

// WRONG: no tenant, no system mode -> 0 rows, silently
const rows = await sql\`SELECT * FROM venues WHERE id = \${venueId}\``}</Code>
      <InfoBox type="warn">
        RLS failures are <strong>silent</strong>: the query returns 0 rows (or an UPDATE changes
        none), not an error. A path that finds its tenant itself and forgot system mode simply finds
        nothing. <Mono>api/test/system-paths.test.mjs</Mono> covers every such path (public pages,
        widget, ordering, website, till and screen pairing, MCP and access tokens, memberships,
        GloriaFood push, the feature board, platform pages, background jobs).
      </InfoBox>
      <H3>Venues per person (migration 416)</H3>
      <P>
        A login can be limited to certain venues (<Mono>users.venues_limited</Mono>, <Mono>user_venues</Mono>, set with{' '}
        <Mono>PUT /api/team/:userId/venues</Mono>, owner only). The limit is read on every request, never kept in memory, and
        set on each transaction as <Mono>app.venue_ids</Mono>; the restrictive policy <Mono>venue_limit</Mono> on every table
        that holds a venue&apos;s data then lets through only those venues&apos; rows. The whole design is in{' '}
        <Mono>docs/VENUE_ACCESS.md</Mono>.
      </P>
      <DataTable
        head={['Part', 'What it does']}
        rows={[
          ['config/venueTables.js', 'Each tenant table\'s class (venue, every, open, unknown, ends, parent, scope, special, group, hidden). A new table calls venue_policy() in its migration.'],
          ['venueAccess/<area>.js', 'Each signed-in route\'s answer: open, group (refused: every venue shares it) or later (refused: not ready). No answer is refused.'],
          ['middleware/venueLimit.js', 'enforceVenueLimit(), last on every route: works out the limit, then refuses (403, code venue_limit) a route that isn\'t open and any id that is a venue not theirs.'],
          ['middleware/stockLevel.js', 'user_venues.stock_level (migration 418): the person\'s Stock level at the venue of the record, the lower of it and the role. /me sends stock_at; the admin reads it with useStockPermission(venueId).'],
          ['config/venueLimit.js', 'runAs(limit, fn) for work outside the person\'s request; asSystem(reason, fn), without which system mode throws for a limited person; wholeGroup(tx, fn) for a group-wide number or check.'],
          ['test/venue-sweep.test.mjs', 'Every open route asked for the other venue\'s rows, by venue and by id; every write sent again. A route or table with no answer fails.'],
        ]}
      />
      <DataTable
        head={['Special case', 'Policy']}
        rows={[
          ['feature_requests, feature_request_upvotes', 'One board every tenant reads and upvotes: a read-all policy (board_read) beside the tenant one; writes are still per tenant.'],
          ['screen_pairings', 'An unclaimed pairing (tenant_id NULL) is any tenant\'s to find by its code; routes/screens.js claims it inside the claiming tenant\'s transaction.'],
          ['table_combination_members', 'No tenant_id: a row is visible when its combination is (EXISTS on table_combinations).'],
          ['sweep_expired_holds()', 'pg_cron calls it with no tenant: it switches system mode on for its DELETE and back (a function\'s SET clause can\'t name a custom setting without superuser).'],
          ['Global tables', 'platform_admins, platform_secrets, platform_interest, backlog_items, schema_migrations: no tenant_id, no RLS; access is gated in the API.'],
        ]}
      />
      <P>
        Migrations run in system mode (<Mono>scripts/migrate.js</Mono> connects with{' '}
        <Mono>app.bypass_rls = on</Mono>), so a data migration sees every tenant&apos;s rows. A new
        table with a <Mono>tenant_id</Mono> must enable and force RLS with the same{' '}
        <Mono>tenant_isolation</Mono> policy in its own migration (176 only covered the tables that
        existed then; see 177&apos;s <Mono>kds_flows</Mono>). Only a table&apos;s owner can force RLS:
        176 refuses to run, listing them, when some tenant tables belong to another role (fix: as
        postgres, <Mono>ALTER TABLE ... OWNER TO macaroonie_user</Mono>).
      </P>
      <H3>Practice copies of venues (migrations 423, 424 and 428)</H3>
      <P>
        Each venue can have one practice copy, a venue row of its own (<Mono>practice_venues</Mono>, <Mono>copied_from</Mono>). Its rows aren&apos;t
        there for anything that hasn&apos;t asked for them: a second restrictive policy, <Mono>practice_limit</Mono>, on every table that
        holds a venue&apos;s rows, in system mode too. The office sends <Mono>X-Practice-Venue</Mono> in the practice view of the Live restaurant page
        (<Mono>lib/api.js</Mono>); <Mono>practiceNow()</Mono> in <Mono>config/venueLimit.js</Mono> puts it on each transaction, and only the
        practice location&apos;s rows and what the whole group shares are seen then. Code outside a request says so with{' '}
        <Mono>atPractice(where, reason, fn)</Mono>; the migration runner sets <Mono>app.practice_venue</Mono> to <Mono>both</Mono>, so a
        migration changes their rows too. A new table with a <Mono>venue_id</Mono> calls <Mono>practice_policy()</Mono> beside{' '}
        <Mono>venue_policy()</Mono>; <Mono>api/test/practice-sweep.test.mjs</Mono> fails without it. The design is{' '}
        <Mono>docs/PRACTICE_LOCATION.md</Mono>.
      </P>
      <P>
        A device or a signed link is found in both worlds with <Mono>findAnywhere()</Mono>, and <Mono>serveVenue()</Mono> puts the rest of its
        request in its own venue&apos;s (<Mono>services/practice.js</Mono>). From the practice location guests, members and gift vouchers are
        neither seen nor written (<Mono>practice_none</Mono>, migration 424), print jobs are kept as printed, and{' '}
        <Mono>isPractice()</Mono> stops emails, notices, report posts and live card payments.
      </P>
      <P>
        <Mono>copyPlace()</Mono> in <Mono>services/practicePlace.js</Mono> makes it from a real venue: that venue&apos;s own rows, by the table list of{' '}
        <Mono>practiceCopy.js</Mono>, with ids worked out from the real ones (<Mono>utils/copiedIds.js</Mono>) so copying again updates the same rows. Shared rows aren&apos;t copied.
        Menu screens and walls are the venue&apos;s, so they are copied, without a TV; <Mono>roomForCopies()</Mono> in{' '}
        <Mono>services/screenSvc.js</Mono> first takes away the ones the real venue has no more and frees their numbers and wall places. Boards and
        playlists are the group&apos;s: one that names a menu only the real venue has is shown with the copy&apos;s menu by{' '}
        <Mono>screenConfig()</Mono>. <Mono>copyLinks()</Mono> puts devices and menu screens at the real ones&apos; places on the floor plan.
        Its staff keep their PINs (the copy has the venue&apos;s PIN salt), without their pay. <Mono>scene_links.taken_by</Mono> says who has a device in
        its live restaurant, where View on Store tech may play.
      </P>
      <P>
        <strong>A training venue</strong> is another thing: an ordinary venue with <Mono>venues.is_training</Mono> (migration 443), in every list and working as any venue does.
        Its rows are left out of what adds venues together, unless it is picked. <Mono>services/training.js</Mono> says which venues those are;{' '}
        <Mono>leavingOut(ids, fn)</Mono> (<Mono>config/venueLimit.js</Mono>) or, on a route, <Mono>leaveTrainingOut</Mono> sets{' '}
        <Mono>app.venues_left_out</Mono> on each transaction, and the practice policies hide those venues&apos; rows with a practice copy&apos;s, so no query changes.
        Every report run does it (<Mono>reports/run.js</Mono>), and <Mono>GET /api/forecast/sales</Mono>, <Mono>/api/menu-margins/sold</Mono>,{' '}
        <Mono>/api/menu-margins/engineering</Mono> and <Mono>/api/recipes/coverage</Mono> without a <Mono>venue_id</Mono>, which say so in <Mono>training_note</Mono>.
        A new route that adds venues&apos; sales together takes one of the two.
      </P>
      <P>
        The office sees a copy only as the practice view of its venue, on <Mono>/live-restaurant</Mono> and its store designer:{' '}
        <Mono>PracticeSwitch.jsx</Mono> in the bar has the switch, Update practice and the PIN. No list of venues has it, and{' '}
        <Mono>PracticeEnds</Mono> (<Mono>components/layout/venue.jsx</Mono>), around the pages of the office and the phone app, goes back to the real
        venues on any other page. Copying goes from the live venue to its copy; the way back is{' '}
        <Mono>useLayout()</Mono> in <Mono>services/sceneSvc.js</Mono>, for the floor plan only and only when someone asks for it: it keeps the plan before it (<Mono>keepPlan()</Mono>), puts each
        real device where its copy stands, and <Mono>undoLayout()</Mono> takes it back. <Mono>comparePlans()</Mono> and <Mono>compareLines()</Mono>{' '}
        (<Mono>shared/scene/compare.js</Mono>) say what is different.
      </P>
      <DataTable
        head={['Route', 'Who', 'What']}
        rows={[
          ['GET /api/practice-location', 'signed in', '{ practices: [{ id, name, copied_from, copied, copied_at }], pin, venues }: the copies, their PIN and the real venues, whichever the office is at. A limited login gets its venues and their copies.'],
          ['POST /api/practice-location', 'owner, admin', '{ copy: venue id }: makes the venue\'s copy or brings it up to date. { id, made, copied, devices, screens, tables, plan, staff, pin }.'],
          ['GET /api/practice-location/:practiceId/layout', 'pos_setup view', 'What using its floor plan at the live venue would change: { live, practice, live_version, practice_version, same, lines, places, unlinked }.'],
          ['POST /api/practice-location/:practiceId/layout', 'pos_setup manage', '{ live_version, practice_version }, as the GET gave them: uses it at the live venue. { version, kept, unlinked, before }. 409 plan_changed when either was saved since.'],
          ['POST /api/practice-location/:practiceId/layout/undo', 'pos_setup manage', '{ version, kept, links }: the plan and the places from before, unless the live plan was saved again since (409).'],
          ['DELETE /api/practice-location/:practiceId', 'owner, admin', 'Takes a copy away with everything done there.'],
        ]}
      />
      <H3>Still filter tenant_id yourself</H3>
      <P>
        RLS is the backstop, not the filter. Every query still says{' '}
        <Mono>tenant_id = $&#123;req.tenantId&#125;</Mono> itself (it also helps the planner), and a
        row loaded by an id from the request must be checked to be the caller&apos;s, so another
        tenant&apos;s id is a clean 404. Routes whose URL carries a venue id
        (<Mono>/api/venues/:id/...</Mono>: schedules, venue settings, test data) register{' '}
        <Mono>requireOwnVenue(param)</Mono> from <Mono>middleware/venue.js</Mono> after{' '}
        <Mono>requireAuth</Mono>. System-mode code has no backstop at all, so its filters are the
        only ones. Test any route you touch with a second tenant&apos;s rows in the database, as a
        role that isn&apos;t a superuser.
      </P>
      <H3>Ids in the body: the venue guard and the route's own checks</H3>
      <P>
        A tenant filter on the row being changed isn't enough: a request can also name other
        rows in its body (a venue, a section, a staff member, an option group), and a route that
        inserts those ids as given makes the caller's rows point at another tenant's (and an
        override's sittings, or a wage default's staff names, could cross over). The
        cross-tenant sweep (Testing below), and a read of the routes it pointed at, found this in
        eight routes taking a venue id in the body and ten taking other ids. Two layers now
        stop it:
      </P>
      <DataTable
        head={['Layer', 'What it checks']}
        rows={[
          ['refuseOtherTenantsVenues (middleware/venue.js)', 'Added to every route by app.js (onRoute, last in the route\'s preHandlers, so after requireAuth). Any key venue_id / *_venue_id or venue_ids / *_venue_ids in the query string or JSON body, at any depth, naming a venue of another tenant: 404 "Venue not found". An id that is no venue at all passes (the route deals with it; a stale id in saved page blocks mustn\'t stop a save). Requests without a tenant (public pages) are left alone.'],
          ['The route', 'Every other id in a body: a table\'s section (venues.js), a combination\'s tables, a staff member\'s role (rota.js), a cash-up day\'s income sources, payment channels and SC sources and a wage week\'s staff (cashRecon.js assertVenueRows()), online ordering\'s menus (orders.js), a dish\'s option groups and options (upsertMenuTree() drops ids that aren\'t the tenant\'s, like unknown dietary codes), an override\'s sittings (schedules.js), translation keys (saveTranslations() skips keys for words the tenant hasn\'t got).'],
        ]}
      />
      <P>
        The venue guard can't know what a <Mono>design_id</Mono> or a <Mono>staff_id</Mono> is,
        so a new route that takes another kind of id in its body must check it itself, and the
        sweep only covers it once the fixtures make a row with that id.
      </P>
      <H3>Connection pooling</H3>
      <P>
        The API connects straight to Postgres (postgres.js pools, no pooler in front).{' '}
        <Mono>withTenant()</Mono> sets the tenant for its transaction only, so it is safe with any
        pooling. <Mono>systemSql</Mono> relies on a connection startup parameter: behind a
        transaction-mode pooler (PgBouncer) that wouldn&apos;t reach Postgres per transaction, and{' '}
        <Mono>withSystem()</Mono> would have to set <Mono>app.bypass_rls</Mono> with{' '}
        <Mono>set_config(..., true)</Mono> at the start of each transaction instead.
      </P>
    </section>
  )
}
