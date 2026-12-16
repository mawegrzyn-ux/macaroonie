// src/pages/docs/simulator.jsx
// The Docs page's "Restaurant simulator" section (the sim area,
// docs/SIMULATOR.md). Docs.jsx gathers every file in this folder (except
// parts.jsx) and shows them by order, then id. For developers only: no
// operator sees the simulator, so it has no Help section.
import { H2, H3, P, Mono, Code, DataTable, InfoBox } from './parts.jsx'

export const id = 'simulator'
export const label = 'Restaurant simulator'
export const order = 475

const RUN = `# a local API of its own (database macaroonie_test_sim1, TZ=UTC, test sign-in)
bash sim/scripts/local-api.sh start sim1 3093          # add --fresh to remake the database

# one service, sped up to 5 real minutes
node sim/run.mjs --base http://127.0.0.1:3093 --seed 42 --minutes 5 \\
  --scenario sim/scenarios/s1-small.json --out /path/to/report.json

# a chain of three venues of one tenant on the real clock (ten with --venues 10)
node sim/run.mjs --base http://127.0.0.1:3093 --seed 42 --minutes 5 \\
  --scenario sim/scenarios/chain-small.json

# the unit tests (random, plan, guard, ledger, reconcile, clock, bases, chain, runChecks, boundary)
node --test sim/test/*.test.mjs

bash sim/scripts/local-api.sh stop sim1                # stops that API's pid only`

const STACK = `# Friday 16:30 at the venue, three API processes, a stack of its own (Linux only, in every mode)
bash sim/scripts/stack.sh start fri --at 'friday 16:30' --processes 3 --port 3111
bash sim/scripts/stack.sh status fri                   # each process's clock against the target
bash sim/scripts/stack.sh run fri -- node sim/run.mjs --seed 42 --minutes 5 \\
  --scenario sim/scenarios/friday-small.json           # start it before 17:15 at the venue
bash sim/scripts/stack.sh stop fri                     # stops what it started; logs stay`

const REPORT = `{ run_id, ok, exit_code, seed, scenario, plan_hash, base, minutes,
  started_at, finished_at,
  dates:    { service_date, trading_day, till_date, warning },
  ids:      { tenant, tenant_slug, venue, menu, stream, station, day,
              devices: { till, counter, kitchen } },
  counts:   { widget_bookings, walk_ins, turned_away, left_holds, no_shows,
              checks_opened, checks_closed, lines, payments,
              kitchen_rounds, kitchen_by_items, kitchen_pulls, kitchen_signals,
              events_sent, events_refused, highest_seq, socket_messages,
              turned_away_list },
  expected: { closed, covers, total, tips, tenders, cash_expected, vat, vat_total },
  checks:   [{ id: 'A1'..'A7', name, ok, mismatches }],
  mismatches: [{ check, what, expected, actual, ids, venue }],
  refused, failures, http_errors, http: { calls, byStatus },
  timings:  { tenant_ms, setup_ms, bookings_ms, service_ms, close_ms,
              read_back_ms, chain_read_back_ms, total_ms },
  plan_size: { guests, walk_ins, counter },
  // from S2
  mismatches_more, bases, failed: ['A2 at v03', 'C3 at v03', ...],
  venues:   [{ n, name, slug, template, ok, plan_hash, ids, dates, counts, expected,
               checks, mismatches, refused, failures, http_errors,
               dates: { service_date, booked_on, early_hours, trading_day,
                        till_date, warnings },
               devices: { till: { id, name, base }, ... },
               addresses: { pooled, spare_left }, plan_size, timings }],
  chain:    { tenant, venues, venues_ok, at_once, booking_peak_in_flight, dates,
              totals: { ledger, forecast, reports }, checks: [C1, C2, C3],
              failures, timings },
  clock:    { mode, at, offset, zone, venue_date, weekday, server_now, same_day,
              skew_ms, warnings },
  processes: [{ base, actors, calls, errors, by_status, probe, health_at_end }],
  assign:   { 'v01/till': { base, addresses, calls }, ... },
  actors:   [{ name, venue, base, addresses, calls, peak_per_min, address_peak,
               s429, planned_peak }] }`

export function Section() {
  return (
    <section id="simulator" data-doc="">
      <H2>Restaurant simulator</H2>
      <P>
        <Mono>sim/</Mono> runs a restaurant against Macaroonie the way real people and devices would, then checks
        that what Macaroonie reports matches what happened. It is for faults that cross areas (a booking that
        becomes a seated table, a check, a kitchen ticket, a payment, a line in the Z) and for a repeatable day
        to run before and after a change. The design, its decisions (D1 to D14, and v3's D-a to D-g) and the later waves are in{' '}
        <Mono>docs/SIMULATOR.md</Mono>; the notes in <Mono>docs/claude/areas/sim.md</Mono>.
      </P>
      <InfoBox type="warn">
        Never on the server. The simulator runs only against an API on this computer: it refuses any other
        address before making a request (exit 2), and signs in with the test-mode sign-in, which a production
        API does not accept. Both launchers refuse a deployed checkout (exit 2) and start the API with a fixed
        list of variables, so no mail or model key in the shell reaches it. Not on an untrusted network
        either: the APIs they start listen on every address of the computer and accept the test sign-in, so
        anyone who can reach the port can act as the platform admin while it runs (outstanding 268).
      </InfoBox>

      <H3>The boundary</H3>
      <P>
        A black box: it uses only the doors real clients use, <Mono>/widget-api</Mono> as guests,{' '}
        <Mono>/pos-api</Mono> as paired devices (<Mono>Device id.secret</Mono>), <Mono>/api</Mono> as an owner and
        the websocket. It never calls services, reads tables or imports from <Mono>api/</Mono>,{' '}
        <Mono>admin/</Mono> or <Mono>pos/</Mono>, and has no npm packages (Node 22.4 or later: global{' '}
        <Mono>fetch</Mono> and <Mono>WebSocket</Mono>). From <Mono>shared/</Mono> it may import only files that{' '}
        <Mono>areas.json</Mono> marks public for their area or that no area claims; S1 uses six:{' '}
        <Mono>pos/ids.js</Mono>, <Mono>pos/pricing.js</Mono> (<Mono>posTax()</Mono>), <Mono>pos/numbers.js</Mono>,{' '}
        <Mono>menuSave.js</Mono>, <Mono>localInfo.js</Mono> and <Mono>orderPricing.js</Mono>{' '}
        (<Mono>vatIncluded()</Mono>). Two gates check it. <Mono>node scripts/check-areas.mjs imports</Mono>,
        run by CI on every pull request, reads <Mono>sim/</Mono> as a closed folder from the sim area's{' '}
        <Mono>imports</Mono> key in <Mono>areas.json</Mono> (the folder, and each allowed <Mono>node:</Mono>{' '}
        built-in with the files that may use it) and fails on anything else, with no baseline; the map also
        covers <Mono>sim/</Mono> and <Mono>docs/SIMULATOR.md</Mono>. <Mono>sim/test/boundary.test.mjs</Mono>{' '}
        checks the same rule, keeps a never-list and a cap on <Mono>shared/</Mono> files, and fails when its
        lists and the key differ.
      </P>

      <H3>Running it</H3>
      <Code>{RUN}</Code>
      <P>
        <Mono>local-api.sh</Mono> makes and migrates the database with <Mono>scripts/test-env.sh</Mono>, writes
        the platform admin row the test sign-in needs, starts the API in test mode with <Mono>TZ=UTC</Mono> and
        keeps its pid in <Mono>sim/.runs/</Mono>. Each run makes a tenant of its own{' '}
        (<Mono>sim-&lt;date&gt;-&lt;seed&gt;-&lt;4 hex&gt;</Mono>); use the simulator&apos;s own database, as
        background jobs run over every tenant in it.
      </P>
      <P>
        A chain scenario (<Mono>chain-small.json</Mono>, from S2) is one tenant with several venues, each running
        S1&apos;s day at the same time; <Mono>--venues N</Mono> (1 to 100) changes the count and{' '}
        <Mono>--at-once N</Mono> how many are set up at a time. Each venue&apos;s template is in{' '}
        <Mono>sim/scenarios/venues/</Mono>, picked by weight from the chain&apos;s mix. A single-venue scenario is
        a chain of one, and its report keeps S1&apos;s fields.
      </P>
      <Code>{STACK}</Code>
      <P>
        <Mono>stack.sh</Mono> runs a stack of its own: a Postgres cluster and a Redis, one to three API processes,
        and with <Mono>--at</Mono> every process on one faked clock (libfaketime, one signed offset), checked
        after start. It is Linux only in every mode; on a Mac only <Mono>local-api.sh</Mono> works. Its
        cluster and folders carry a hash of the checkout&apos;s path, so another checkout&apos;s stack of the
        same name is never touched. <Mono>run</Mono> runs the simulator on the same clock with the stack&apos;s
        bases. A scenario with a <Mono>clock</Mono> (<Mono>friday-small.json</Mono>: a Friday, before 17:15)
        books and sells on the same day, and exits 2 when the server&apos;s day is not that one, is before the
        trading day turns (04:00 at the venue) or is past the time, or the runner&apos;s clock is more than 5 s
        off: start the run within about 45 minutes of a stack started at 16:30. Each actor keeps to one API
        process: a venue&apos;s till on one, its kitchen screen on the next, its counter on the one before.
      </P>

      <H3>What a run does</H3>
      <DataTable
        head={['Step', 'What happens']}
        rows={[
          ['0 guard', 'baseProblem() on every base: http only, to localhost, 127.0.0.1 or [::1], no path. The plan and every venue\'s addresses are worked out before any request. GET /api/me probes the sign-in and the clock on each base. A warning when the venue is before its trading day turns (K1 then allows the day before; a scenario with a clock refuses that hour).'],
          ['1 plan', 'buildPlan(scenario, seed): who books for when, party sizes, dishes, dwell times, tenders, tips and how each kitchen round is finished. Plain data, no requests; planHash() names it. A chain picks each venue\'s template on a fork of its own, so a venue added moves no other venue\'s plan; S1\'s scenarios keep S1\'s hash.'],
          ['2 set-up', 'The tenant once, with one tenant-wide menu (whole tree) published. Then pass 1, a few venues at a time: venue, schedule and rules, tables and a combination, the revenue stream with the shared menu, staff with till roles, the kitchen station and flow. Then pass 2: each venue\'s tills, counters and kitchen screen paired, each with its socket, after every office write.'],
          ['3 bookings', "Widget guests on the venue's next open day (with a scenario that has a clock, today): slots, the nearest open one, a hold (starts_at a full instant with Z), confirm or leave. Every venue at once, at most 32 requests in flight across the chain. A guest who loses a race (409) re-reads the slots once; a 422 on a hold is never right here and counts as an unexpected answer."],
          ['4 service', 'On a sped-up clock, every venue at once: the host seats parties and walk-ins (a staff hold, then a walk-in booking), servers open checks on the venue\'s tills, send rounds and take payment, the counter takes orders, the kitchen screen pulls on each kitchen signal and every 3 s and finishes each round by items or by a bump, no-shows are marked.'],
          ['5 close', 'Each manager closes the day with the cash expected from the venue\'s ledger.'],
          ['6 read back', "Per venue, six at a time: bookings, checks and their states (read by up to six auditors, each kept under 150 calls a minute), kitchen orders, conflicts, the day's figures and /pos-api/sync. It runs whatever the run reached. Then the chain's: the venues, the menus, the forecast reader's day and the reports engine's till.checks and till.days by venue."],
          ['7 reconcile', 'Checks A1 to A7 per venue against its ledger and template, then C1 to C3, K1 and P1; the report; the exit code.'],
        ]}
      />

      <H3>The checks</H3>
      <DataTable
        head={['Check', 'Holds when']}
        rows={[
          ['A1 Set-up', "The stream sells the menu; the staff have till roles; the devices are linked; the till's config holds exactly the scenario's dishes at its prices, each Standard 20% by posTax()."],
          ['A2 Bookings', "Every booking made is listed with the status last set and its covers, none other; no two occupying bookings share a physical table, checked after the booking phase, at each seat, and at the end by the ledger's own times (the server frees a table at checked_out, no_show and cancelled). The outcome floor: at least the scenario's expect.min_widget_bookings and min_walk_ins (one of each by default), at most its max_turned_away, so a server that turns every guest away does not pass."],
          ['A3 Checks', "Every check opened exists, closed, with the ledger's covers, table, lines (item, qty, unit price, VAT rate), total, paid and tips; none other; none open."],
          ['A4 Events', 'Every event answered ok; no conflicts at the venue; every step finished.'],
          ['A5 Kitchen', "Each check's sent lines are on its kitchen order and done at the station; one live bump record per round, made the way the ledger says; each socket heard the highest seq and /pos-api/sync's final one."],
          ['A6 The Z', "Closed; closed checks, covers, sales total, each tender's count, amount and tips, cash expected and VAT per rate equal the ledger; no open checks; the VAT lines add up to the VAT total."],
          ['A7 HTTP', 'No 5xx, no 429, no answer a call did not expect (per venue, by the actor that made the call).'],
          ['C1 Chain set-up', 'One tenant; GET /api/venues holds exactly the venues made, with their names and slugs; one tenant-wide menu, published, named by every venue\'s stream; every tenant-level call answered as expected.'],
          ['C2 Group figures', 'Per venue, the ledger equals the forecast reader\'s till channel and the reports engine\'s sales, checks and covers (till.checks) and cash expected (till.days); each reader\'s group total equals the sum of the ledgers. The till is final or so far: on the venue\'s trading day the reader marks every channel so far.'],
          ['C3 Every venue', 'Every venue passed A1 to A7 (there is no floor); the report names each one that did not.'],
          ['K1 Clock', 'Each base within 5 s of the runner at the start and the end. With a clock: bookings and the day closed on one date, on the weekday asked. Without: bookings on the next open day after the venue\'s date when they were made, and the day closed on that date, or the day before when the run started before the trading day turned.'],
          ['P1 Processes', 'Every base answered the probe and the health check at the end and served calls; with two or more, each venue\'s till and kitchen screen on different bases and its A5 passed; with three, the counter on a third.'],
        ]}
      />
      <P>
        The top-level A1 to A7 hold when every venue&apos;s do. Each venue keeps all of its mismatches; the top
        level keeps the first 200 and counts the rest in <Mono>mismatches_more</Mono>.
      </P>

      <H3>The report and exit codes</H3>
      <P>
        One JSON report, printed and written to <Mono>--out</Mono> (or <Mono>sim/.runs/&lt;run id&gt;/report.json</Mono>).
        Exit 0 when everything matched; 1 on any mismatch, refused event, failed step or unexpected answer; 2 when
        the run could not start (an address refused, the sign-in probe failed, a bad scenario, an unknown
        option). On exit 2 the reason is in <Mono>error</Mono>, also on stderr and in <Mono>--out</Mono>. On
        exit 1 the last stderr line names the failing checks and venues (<Mono>failed</Mono>); then read{' '}
        <Mono>mismatches</Mono> and the API&apos;s log (<Mono>sim/.runs/api-&lt;name&gt;.log</Mono>, or{' '}
        <Mono>sim/.runs/stack-&lt;name&gt;/api-&lt;port&gt;.log</Mono> on a stack). The same seed
        gives the same plan and hash; which guest wins a slot both want can still vary between runs. A part of
        the read-back that could not be read is one mismatch in its check (<Mono>read back: the checks</Mono>),
        not one per booking or check. Actual figures appear only inside mismatches.
      </P>
      <Code>{REPORT}</Code>
      <P>
        For a chain of more than one venue the top-level <Mono>ids</Mono> are the tenant&apos;s (tenant,
        tenant_slug, menu); <Mono>counts</Mono>, <Mono>expected</Mono> and <Mono>plan_size</Mono> are summed
        over the venues, and the lists and per-device maps (<Mono>socket_messages</Mono>,{' '}
        <Mono>turned_away_list</Mono>) stay in <Mono>venues[]</Mono>; a top-level date is null when the venues
        differ. From S2 a mismatch about one venue carries its <Mono>venue</Mono> (its n); one about the run
        (the tenant, a group total, a base&apos;s clock) has none.
      </P>

      <H3>Scenarios</H3>
      <P>
        <Mono>sim/scenarios/s1-small.json</Mono>: Europe/London, one sitting 17:30 to 22:00, 15 minute slots, 90
        minute tables; eight tables and one combination of two fours; three menu sections, ten dishes; 16 widget
        guests (2 leave their hold, 2 do not show), 6 walk-ins, 12 counter orders; 40% cash, tips on a quarter of
        card payments, desserts on a third of tables; it expects at least 10 widget bookings and 1 walk-in given
        a table, and at most 8 guests turned away. <Mono>s1-busy.json</Mono> doubles the guests; the widget fills
        every table there, so its floor waives walk-ins (outstanding 227). <Mono>scenarioProblems()</Mono>{' '}
        refuses a scenario whose longest stay would overrun a booking, or whose floor asks for more than it plans.
      </P>
      <P>
        <Mono>chain-small.json</Mono>: three venues of Sim Group, each template drawn by weight (small twice as
        likely as busy; seed 42 gives busy, busy, small), S1&apos;s menu shared by all, every venue expected to
        pass. <Mono>friday-small.json</Mono>: the same on a Friday, the run started before 17:15. Templates
        (<Mono>venues/small.json</Mono> with three tables more than S1&apos;s room, so walk-ins find a table on
        almost every plan, outstanding 267; <Mono>venues/busy.json</Mono> with two tills) are
        S1&apos;s scenarios without the chain&apos;s own keys (name, menu, real minutes, clock). A chain is
        refused past 100 venues, a template with a menu, a venue whose guests do not fit its block of addresses,
        or one whose plan passes the read-back caps (500 checks, 800 kitchen orders).
      </P>

      <H3>Limits</H3>
      <P>
        On the real clock bookings go on the venue&apos;s next open day and sales on today&apos;s trading day; a
        Friday stack puts both on one date, but its clock runs at real speed, so kitchen times are real seconds.
        An app-level clock per tenant, for a deployed environment, is the Deployed wave&apos;s (outstanding 222).
        Device prices are trusted, so A1 checks figures agree with the scenario, not the server&apos;s pricing.
        One kitchen screen a venue. No integrated card, kiosk, online orders, modifiers, discounts, voids or
        refunds yet (online and the kiosk are S3a, the rest S3b). Outstanding items 220 to 230 and 260 to 268
        in <Mono>docs/claude/outstanding/sim.md</Mono>.
      </P>
    </section>
  )
}
