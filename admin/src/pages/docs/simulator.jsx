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

# the unit tests (random, plan, guard, ledger, reconcile, boundary)
node --test sim/test/*.test.mjs

bash sim/scripts/local-api.sh stop sim1                # stops that API's pid only`

const REPORT = `{ run_id, ok, exit_code, seed, scenario, plan_hash, base, minutes,
  started_at, finished_at,
  dates:    { service_date, trading_day, till_date, warning },
  ids:      { tenant, tenant_slug, venue, menu, stream, station, day,
              devices: { till, counter, kitchen } },
  counts:   { widget_bookings, walk_ins, turned_away, left_holds, no_shows,
              checks_opened, checks_closed, lines, payments,
              kitchen_rounds, kitchen_by_items, events_sent, events_refused,
              highest_seq, socket_messages, turned_away_list },
  expected: { closed, covers, total, tips, tenders, cash_expected, vat, vat_total },
  checks:   [{ id: 'A1'..'A7', name, ok, mismatches }],
  mismatches: [{ check, what, expected, actual, ids }],
  refused, failures, http_errors, http: { calls, byStatus },
  timings:  { setup_ms, bookings_ms, service_ms, close_ms, read_back_ms, total_ms },
  plan_size: { guests, walk_ins, counter } }`

export function Section() {
  return (
    <section id="simulator" data-doc="">
      <H2>Restaurant simulator</H2>
      <P>
        <Mono>sim/</Mono> runs a restaurant against Macaroonie the way real people and devices would, then checks
        that what Macaroonie reports matches what happened. It is for faults that cross areas (a booking that
        becomes a seated table, a check, a kitchen ticket, a payment, a line in the Z) and for a repeatable day
        to run before and after a change. The design, its decisions (D1 to D14) and the later waves are in{' '}
        <Mono>docs/SIMULATOR.md</Mono>; the notes in <Mono>docs/claude/areas/sim.md</Mono>.
      </P>
      <InfoBox type="warn">
        S1 runs only against an API on this computer. It refuses any other address before making a request
        (exit 2), and signs in with the test-mode sign-in, which a production API does not accept.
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

      <H3>What a run does</H3>
      <DataTable
        head={['Step', 'What happens']}
        rows={[
          ['0 guard', 'baseProblem(): http only, to localhost, 127.0.0.1 or [::1], no path; GET /api/me probes the sign-in. A warning when the venue is before its trading day turns.'],
          ['1 plan', 'buildPlan(scenario, seed): who books for when, party sizes, dishes, dwell times, tenders, tips and how each kitchen round is finished. Plain data, no requests; planHash() names it.'],
          ['2 set-up', 'From an empty tenant: venue, schedule and rules, tables and a combination, the menu (whole tree), the revenue stream with the menu, staff with till roles, the kitchen station and flow; a till, a counter till and a kitchen screen paired, each with its socket.'],
          ['3 bookings', "Widget guests on the venue's next open day: slots, the nearest open one, a hold (starts_at a full instant with Z), confirm or leave. A guest who loses a race (409) re-reads the slots once; a 422 on a hold is never right here and counts as an unexpected answer."],
          ['4 service', 'On a sped-up clock: the host seats parties and walk-ins (a staff hold, then a walk-in booking), servers open checks, send rounds and take payment, the counter takes orders, the kitchen screen finishes each round by items or by a bump, no-shows are marked. Parties, walk-ins and counter orders run at once.'],
          ['5 close', 'The manager closes the day with the cash expected from the ledger.'],
          ['6 read back', "Bookings, checks and their states, kitchen orders, conflicts, the day's figures and /pos-api/sync, through the same doors. It runs whatever the run reached: when the close fails, everything but the day report is still read and compared."],
          ['7 reconcile', 'Checks A1 to A7 against the ledger and the scenario; the report; the exit code.'],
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
          ['A7 HTTP', 'No 5xx, no 429, no answer a call did not expect.'],
        ]}
      />

      <H3>The report and exit codes</H3>
      <P>
        One JSON report, printed and written to <Mono>--out</Mono> (or <Mono>sim/.runs/&lt;run id&gt;/report.json</Mono>).
        Exit 0 when everything matched; 1 on any mismatch, refused event, failed step or unexpected answer; 2 when
        the run could not start (an address refused, the sign-in probe failed, a bad scenario). The same seed
        gives the same plan and hash; which guest wins a slot both want can still vary between runs. A part of
        the read-back that could not be read is one mismatch in its check (<Mono>read back: the checks</Mono>),
        not one per booking or check. Actual figures appear only inside mismatches.
      </P>
      <Code>{REPORT}</Code>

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

      <H3>Limits in S1</H3>
      <P>
        The server&apos;s clock is real: bookings go on the venue&apos;s next open day, sales on today&apos;s trading
        day, and kitchen times are real seconds (a clock the simulator controls is S2, outstanding 222). Device
        prices are trusted, so A1 checks figures agree with the scenario, not the server&apos;s pricing. No
        integrated card, kiosk, online orders, modifiers, discounts, voids or refunds yet (S3). Outstanding items
        220 to 230 in <Mono>docs/claude/outstanding/sim.md</Mono>.
      </P>
    </section>
  )
}
