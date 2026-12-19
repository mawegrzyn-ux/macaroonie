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

# load mode (S4): every venue's arrivals twice over; a new plan hash, the x1 hash beside it
node sim/run.mjs --base http://127.0.0.1:3093 --seed 42 --minutes 3 \\
  --scenario sim/scenarios/chain-small.json --arrivals-x 2

# the unit tests (random, plan, guard, ledger, reconcile, clock, bases, chain, runChecks, online,
# kiosk, load, scenario, thresholds, usage, venueAddress, boundary)
node --test sim/test/*.test.mjs

bash sim/scripts/local-api.sh stop sim1                # stops that API's pid only`

const STACK = `# Friday 16:30 at the venue, three API processes, a stack of its own (Linux only, in every mode)
bash sim/scripts/stack.sh start fri --at 'friday 16:30' --processes 3 --port 3111
bash sim/scripts/stack.sh status fri                   # each process's clock against the target
bash sim/scripts/stack.sh run fri -- node sim/run.mjs --seed 42 --minutes 5 \\
  --scenario sim/scenarios/friday-small.json           # start it before 17:15 at the venue
# S4 part 2: stack.sh run samples every process each 5 s into sim/.runs/stack-fri/usage.csv;
# run hands its pid to the runner (exec): Ctrl-C or kill <pid> stops it, the sampler stops within 5 s
# --venue-address puts each venue's devices on one address, as behind its router
# exits 1 at --minutes 3: on the 90-times clock the kitchen screen passes 200 calls a minute on one
# address (outstanding 279); read load.venue_address, not the API logs
bash sim/scripts/stack.sh run fri -- node sim/run.mjs --seed 42 --minutes 3 \\
  --scenario sim/scenarios/friday-small.json --venue-address
bash sim/scripts/stack.sh stop fri                     # stops what it started; logs stay

# the 50-venue Friday on a fresh stack: about 25 minutes from start to report
bash sim/scripts/stack.sh start fri50 --at 'friday 16:30' --processes 3 --port 3121
bash sim/scripts/stack.sh run fri50 -- node sim/run.mjs --seed 42 --minutes 20 \\
  --scenario sim/scenarios/friday-chain.json
bash sim/scripts/stack.sh stop fri50

# S4 part 3: the load scenario on a fresh stack, about 17 minutes; exit 0 while the server keeps up
bash sim/scripts/stack.sh start load --at 'friday 16:30' --processes 3 --port 3161
bash sim/scripts/stack.sh run load -- node sim/run.mjs --seed 42 --minutes 10 \\
  --scenario sim/scenarios/friday-chain-load.json
bash sim/scripts/stack.sh stop load`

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
  checks:   [{ id: 'A1'..'A7', 'A10', 'A11', name, ok, mismatches }],
            // P1's row also holds online_not_tried: ['v03'] when a venue's online
            // orders placed were all on its kitchen screen's base (not a failure)
  mismatches: [{ check, what, expected, actual, ids, venue }],
  refused, failures, http_errors, http: { calls, byStatus },
  timings:  { tenant_ms, setup_ms, bookings_ms, service_ms, close_ms,
              read_back_ms, chain_read_back_ms, total_ms },
  plan_size: { guests, walk_ins, counter, online, kiosk },   // online, kiosk only when planned
  // from S2
  mismatches_more, bases, failed: ['A2 at v03', 'C3 at v03', ...],
  venues:   [{ n, name, slug, template, ok, plan_hash, ids, dates, counts, expected,
               checks, mismatches, refused, failures, http_errors,
               dates: { service_date, booked_on, early_hours, trading_day,
                        till_date, warnings },
               devices: { till: { id, name, base }, ... },
               addresses: { pooled, spare_left }, plan_size,
               timings,   // with waves (S4) also wave_wait_ms, the wait before its wave
               // from S3a, with online guests: counts.online_placed,
               // online_turned_away, online_failed_payment, online_not_placed,
               // online_completed, online_kitchen_finished, online_pay_at_venue,
               // online_demo, online_total; and the group's email log
               emails: { group_wide, by_status, failed, sent, rows_read },
               // with kiosk guests: counts.kiosk_orders, kiosk_card,
               // kiosk_paid_at_counter, kiosk_declined, kiosk_retried,
               // kiosk_not_placed, kiosk_card_attempts, kiosk_total,
               // kiosk_waits: { kiosk: { orders, mean_wait_ms, longest_wait_ms } },
               // the real ms the server took for the guest ahead, not a queue
               // at a real kiosk (outstanding 275);
               // ids.devices.kiosk and ids.card_readers: { kiosk: id }
             }],
  chain:    { tenant, venues, venues_ok, at_once, booking_peak_in_flight, dates,
              totals: { ledger, forecast, reports }, checks: [C1, C2, C3],
              // from S3a, per channel: ledger { till, kiosk_orders, kiosk,
              // online_orders, online }, forecast { till, kiosk, online }.
              // ledger.total is the checks only (till and kiosk, the Z's
              // figure), online beside it; forecast.total is every channel
              // (till, kiosk and online), so it is ledger.total plus online
              failures, timings },
  clock:    { mode, at, offset, zone, venue_date, weekday, server_now, same_day,
              skew_ms, warnings },
  processes: [{ base, actors, calls, errors, by_status, probe, health_at_end }],
  assign:   { 'v01/till': { base, addresses, calls }, ... },
  actors:   [{ name, venue, base, addresses, calls, peak_per_min, address_peak,
               s429, planned_peak }],
  // from S4, in every run
  scenario_extends,            // the file it started from, when it names one
  load:     { arrivals_x, plan_hash_x1,   // the x1 hash only when x is not 1
              waves: [{ wave, after_mins, starts_at, venues: ['v01', ...] }],
              groups: { widget: { count, p50, p95, p99, max, mean, s429, s5xx,
                                  unexpected, no_answer, retries }, office, 'pos-events',
                        'pos-sync', 'kitchen-sync', card, pairing, 'order-api', reports },
              all, per_minute: [{ minute, at, calls, s429, s5xx, groups }],
              events_per_sec: { window_s, chain: { accepted, seconds, mean_per_sec,
                                peak_per_sec, after_service }, venues: { v01: { ... } } },
              refused_by_code, conflicts: { total, venues }, duplicates: { events, retries },
              runner: { samples, resolution_ms, lag_p50, lag_p99, lag_max, lag_mean,
                        run: { ... }, starts, late_starts, late_share, worst_late_ms,
                        late_ms },
              // from S4 part 2
              usage: { sampled, interval_s, samples, from, to,   // under stack.sh run
                       processes: { 'api-3155': { samples, pid, cpu_peak, cpu_mean,
                                    rss_peak, rss_mean, over_512mb, restarted, gone },
                                    redis, postgres: { pids_max, ... }, runner },
                       total_rss_peak, machine: { cores, cpu_peak, cpu_mean, rss_peak,
                       rss_mean }, over_512mb: ['api-3156'], rss_flag_mb, file },
                       // off a stack: { sampled: false, why }
              venue_address: { limit, peak_per_min, of_limit, busiest, s429,   // null without
                               venues: { v01: { address, peak_per_min, of_limit, base, s429,
                                 by_base: [{ base, devices, calls, peak_per_min,
                                             planned_peak, s429 }] } } },
              thresholds: { set, skipped, results: [{ threshold, limit, value, ok, why,
                            process }], runner_kept_up, measured } } }
  // checks from S4 part 2, after P1 when the report has load:
  // { id: 'L1'..'L3', name, ok, mismatches, skipped (L2, none set), not_server (L2) }`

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
        list of variables, so no mail or model key in the shell reaches it. That list holds{' '}
        <Mono>HOST=127.0.0.1</Mono>: the APIs they start accept the test sign-in, so they answer on this
        computer only, never on its other addresses (outstanding 268). A stack&apos;s Redis and Postgres listen
        on localhost only too.
      </InfoBox>

      <H3>The boundary</H3>
      <P>
        A black box: it uses only the doors real clients use, <Mono>/widget-api</Mono> as guests,{' '}
        <Mono>/pos-api</Mono> as paired devices (<Mono>Device id.secret</Mono>), <Mono>/api</Mono> as an owner and
        the websocket. It never calls services, reads tables or imports from <Mono>api/</Mono>,{' '}
        <Mono>admin/</Mono> or <Mono>pos/</Mono>, and has no npm packages (Node 22.4 or later: global{' '}
        <Mono>fetch</Mono> and <Mono>WebSocket</Mono>). From <Mono>shared/</Mono> it may import only files that{' '}
        <Mono>areas.json</Mono> marks public for their area or that no area claims; it uses seven:{' '}
        <Mono>pos/ids.js</Mono>, <Mono>pos/pricing.js</Mono> (<Mono>posTax()</Mono>), <Mono>pos/numbers.js</Mono>,{' '}
        <Mono>menuSave.js</Mono>, <Mono>localInfo.js</Mono>, <Mono>orderPricing.js</Mono>{' '}
        (<Mono>vatIncluded()</Mono>) and, from S3a, <Mono>kiosk.js</Mono> (<Mono>kioskOrder()</Mono>, public
        for the kiosk area). With what they import that is 27 <Mono>shared/</Mono> files. Two gates check it. <Mono>node scripts/check-areas.mjs imports</Mono>,
        run by CI on every pull request, reads <Mono>sim/</Mono> as a closed folder from the sim area's{' '}
        <Mono>imports</Mono> key in <Mono>areas.json</Mono> (the folder, and each allowed <Mono>node:</Mono>{' '}
        built-in with the files that may use it) and fails on anything else, with no baseline; the map also
        covers <Mono>sim/</Mono> and <Mono>docs/SIMULATOR.md</Mono>. <Mono>sim/test/boundary.test.mjs</Mono>{' '}
        checks the same rule, keeps a never-list and the seven <Mono>shared/</Mono> files by name (a file
        swapped for another fails, not only one added), and fails when its lists and the key differ.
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
        process: a venue&apos;s till on one, its kitchen screen on the next, its counter on the one before;
        guests spread over them by number, online guest 1 always off the kitchen screen&apos;s, so an online
        order crosses processes. The service runs until the last guest leaves, about 15% past{' '}
        <Mono>--minutes</Mono>, and prints a progress line every two minutes (the service clock, venues still
        serving, checks closed, calls so far, failed steps); each venue logs again only when it closes.
      </P>
      <P>
        Load mode (S4, part 1): every run times each call into a histogram for its route group
        (<Mono>widget</Mono>, <Mono>office</Mono>, <Mono>pos-events</Mono>, <Mono>pos-sync</Mono>,{' '}
        <Mono>kitchen-sync</Mono>, <Mono>card</Mono>, <Mono>pairing</Mono>, <Mono>order-api</Mono>,{' '}
        <Mono>reports</Mono>; buckets from 1 ms to 30 s, 20 to a decade) and reports the figures in{' '}
        <Mono>load</Mono>. <Mono>--arrivals-x X</Mono> (1 to 10, or <Mono>load.arrivals_x</Mono>) puts every
        venue&apos;s arrivals times X, seeded as before: the plan hash changes, and the report keeps the x1 hash
        beside it. Order floors scale with X; the widget booking floor does not (the room caps it), the walk-in floor is waived above x1 (the widget guests fill the room first), and the turned-away
        limits grow by the guests added; a venue that no longer fits its block or the read-back caps is exit 2.
        A chain&apos;s <Mono>load.waves</Mono> starts its venues&apos; services in waves, each{' '}
        <Mono>after_mins</Mono> real minutes after the first. A scenario may start from one other file in{' '}
        <Mono>sim/scenarios/</Mono> with <Mono>extends</Mono>. A scenario without <Mono>load</Mono> and without{' '}
        <Mono>--arrivals-x</Mono> keeps its plan hash.
      </P>
      <P>
        Load mode, part 2. Under <Mono>stack.sh run</Mono> a sampler writes each API process, Redis, Postgres
        (with its backends), the runner and the machine every 5 s to{' '}
        <Mono>sim/.runs/stack-&lt;name&gt;/usage.csv</Mono> (CPU from <Mono>/proc</Mono>, memory as RSS) and
        stops with the run; <Mono>load.usage</Mono> gives each one&apos;s CPU and memory, peak and mean, and names
        any API process past 512 MB (PM2 restarts a worker there on the server). A scenario&apos;s{' '}
        <Mono>load.thresholds</Mono> (<Mono>p95_ms</Mono> and <Mono>p99_ms</Mono> per route group or{' '}
        <Mono>all</Mono>, <Mono>max_5xx</Mono>, <Mono>max_429</Mono>, <Mono>max_refused</Mono>,{' '}
        <Mono>max_runner_lag_p99_ms</Mono>, <Mono>max_rss_mb</Mono>) is checked by L2; a run meant to bend exits 1
        and still writes its report. <Mono>--venue-address</Mono> puts every device of a venue (tills,
        counters, kitchen screen, kiosks) on the venue&apos;s one address with no pool, as behind its router, and{' '}
        <Mono>load.venue_address</Mono> says how close each venue came to the API&apos;s 200 calls a minute per
        process. At <Mono>--minutes 3</Mono> a venue&apos;s evening runs 90 times faster, and the kitchen screen
        alone passed 200 on its process (outstanding 279).
      </P>
      <P>
        The calibration (S4 part 3, <Mono>docs/SIMULATOR.md</Mono> 9.17): five runs of the 50-venue Friday on
        fresh three-process stacks, 4 cores and 16 GB. At x1 (20 and 10 real minutes, and with{' '}
        <Mono>--venue-address</Mono>) every check passed, but device events were past 500 ms at their p95 (562
        to 631 ms) with the computer using about one core of four: they queue on each venue&apos;s sequencer
        lock and the database connections (outstanding 281). At x2 every API process passed 512 MB (283). At x3
        over 5 minutes the computer was the limit, events took 17.8 s at p95 and 24 venues failed, the runner
        keeping up. <Mono>friday-chain-load.json</Mono> extends the Friday with three waves and thresholds at
        about twice the 10-minute run&apos;s figures, and exits 0 at <Mono>--minutes 10</Mono>; run it after a
        change to the till, kitchen or ordering routes. A 50-venue run takes 13 to 25 minutes and at most 5.4 GB
        of memory in use; Postgres&apos;s summed RSS in the report (9 to 12 GB) is not what it needs (280).
        The thresholds were set on this computer. On another, run it once on unchanged <Mono>main</Mono> first:
        if it fails there, the computer is slower, not the server; judge the saved report again against looser
        thresholds with <Mono>recheckReport()</Mono> and compare a change against that run.
      </P>

      <H3>What a run does</H3>
      <DataTable
        head={['Step', 'What happens']}
        rows={[
          ['0 guard', 'baseProblem() on every base: http only, to localhost, 127.0.0.1 or [::1], no path. The plan and every venue\'s addresses are worked out before any request. GET /api/me probes the sign-in and the clock on each base. A warning when the venue is before its trading day turns (K1 then allows the day before; a scenario with a clock refuses that hour).'],
          ['1 plan', 'buildPlan(scenario, seed): who books for when, party sizes, dishes, dwell times, tenders, tips and how each kitchen round is finished. Plain data, no requests; planHash() names it. A chain picks each venue\'s template on a fork of its own, so a venue added moves no other venue\'s plan; S1\'s scenarios keep S1\'s hash.'],
          ['2 set-up', 'The tenant once, with one tenant-wide menu (whole tree) published. Then pass 1, a few venues at a time: venue, schedule and rules, tables and a combination, the revenue stream with the shared menu, staff with till roles, the kitchen station and flow, and (S3a, a venue with online guests) online ordering: every setting, pay at the venue and the demo gateway, accepted by itself, the Collection order type and the stream, the hours (the chain\'s ordering windows on a Friday stack, all day on the real clock), the menu put online through Menu times, the settings read back; and (a venue with kiosk guests) a test card machine per kiosk. Then pass 2: each venue\'s tills, counters, kitchen screen and kiosks paired, each with its socket, after every office write; a kiosk with settings naming the stream and its card machine.'],
          ['3 bookings', "Widget guests on the venue's next open day (with a scenario that has a clock, today): slots, the nearest open one, a hold (starts_at a full instant with Z), confirm or leave. Every venue at once, at most 32 requests in flight across the chain. A guest who loses a race (409) re-reads the slots once; a 422 on a hold is never right here and counts as an unexpected answer."],
          ['4 service', 'On a sped-up clock, every venue at once: the host seats parties and walk-ins (a staff hold, then a walk-in booking), servers open checks on the venue\'s tills, send rounds and take payment, the counter takes orders, the kitchen screen pulls on each kitchen signal and every 3 s and finishes each round by items or by a bump, no-shows are marked. Online guests (S3a) order through /order-api for asap, with an email at sim.invalid and the privacy words, paying at the venue or by the demo gateway (a planned share fails and leaves); the kitchen finishes each web- order the planned way; the venue\'s orders actor (v07/orders) waits for ready (every 2 s, up to 30 s), takes a pay-at-venue order\'s payment in cash or by the card terminal and completes the order. A 422 slot_unavailable is the only online turn-away. Kiosk guests (S3a) order one at a time per kiosk, waiting in its queue when it is busy: the order built with kioskOrder() from shared/kiosk.js as the kiosk app does; by card, a payment started on the kiosk\'s test card machine and the card tapped (a planned share declined, then tried again or the guest leaves and nothing is sent), the order sent with a card_integrated payment naming the attempt; or sent unpaid, and the guest walks to the counter, whose till sends it to the kitchen, takes the cash and closes it.'],
          ['5 close', 'Each manager closes the day with the cash expected from the venue\'s ledger.'],
          ['6 read back', "Per venue, six at a time: bookings, checks and their states (read by up to six auditors, each kept under 150 calls a minute), kitchen orders, conflicts, the day's figures and /pos-api/sync; with online guests also the ordering settings, the day's orders (each read whole) and the email log; with kiosks each kiosk's set-up and every card machine attempt, read as the kiosk. It runs whatever the run reached. Then the chain's: the venues, the menus, the forecast reader's day and the reports engine's till.checks and till.days by venue."],
          ['7 reconcile', 'Checks A1 to A7, A10 and A11 per venue against its ledger and template, then C1 to C3, K1 and P1, and from S4 part 2 L1 to L3 over the load figures; the report; the exit code.'],
        ]}
      />

      <H3>The checks</H3>
      <DataTable
        head={['Check', 'Holds when']}
        rows={[
          ['A1 Set-up', "The stream sells the menu; the staff have till roles; the devices are linked; the till's config holds exactly the scenario's dishes at its prices, each Standard 20% by posTax(). With online guests: ordering on, both payment methods kept (the PUT drops one it does not know without an error), accepted by itself, the Collection type, the venue\'s stream, the menu online. With kiosks: each kiosk on the venue\'s stream, its card machine one made at the venue, named in its config, a test machine."],
          ['A2 Bookings', "Every booking made is listed with the status last set and its covers, none other; no two occupying bookings share a physical table, checked after the booking phase, at each seat, and at the end by the ledger's own times (the server frees a table at checked_out, no_show and cancelled). The outcome floor: at least the scenario's expect.min_widget_bookings and min_walk_ins (one of each by default), at most its max_turned_away, so a server that turns every guest away does not pass."],
          ['A3 Checks', "Every check opened exists, closed, with the ledger's covers, table, lines (item, qty, unit price, VAT rate), total, paid and tips; none other; none open."],
          ['A4 Events', 'Every event answered ok; no conflicts at the venue; every step finished.'],
          ['A5 Kitchen', "Each check's sent lines are on its kitchen order and done at the station; one live bump record per round, made the way the ledger says; each socket heard the highest seq and /pos-api/sync's final one."],
          ['A6 The Z', "Closed; closed checks, covers, sales total, each tender's count, amount and tips, cash expected and VAT per rate equal the ledger; no open checks; the VAT lines add up to the VAT total."],
          ['A7 HTTP', 'No 5xx, no 429, no answer a call did not expect (per venue, by the actor that made the call).'],
          ['A10 Online', "S3a, a venue with online guests. Every order placed is in the venue's orders of its day with the ledger's lines, total and VAT, completed, paid once by the planned method; a failed demo payment left no placed order, no sale and no kitchen order; each order reached the kitchen once as web-<id> and was finished once, the planned way; no order is a check; no order the simulator did not place. The email log holds no sent row and only sim.invalid addresses. The floor: expect.min_online_orders (one by default) and max_online_turned_away."],
          ['A11 Kiosk', "S3a, a venue with kiosk guests. Every kiosk order placed is a closed counter-mode check whose server and opener are the kiosk, with the ledger's lines and total; by card, one card_integrated payment for the total naming the approved attempt, which reads approved, for the amount, on the check; at the counter, one cash payment for the total, closed by a server, not the kiosk. Every tap the plan asked to decline was answered declined, reads declined and is on no check (chosen by the planned result, so a decline answered approved is never taken for a payment; the kiosk step also fails); a declined order that left made no check and no kitchen order; no kiosk check the simulator did not place. The floor: expect.min_kiosk_orders (one by default)."],
          ['C1 Chain set-up', 'One tenant; GET /api/venues holds exactly the venues made, with their names and slugs; one tenant-wide menu, published, named by every venue\'s stream; every tenant-level call answered as expected.'],
          ['C2 Group figures', 'Per venue, the ledger equals the forecast reader\'s till channel (from S3a the table and counter checks, with the kiosk channel the kiosk\'s checks and the online channel the orders placed, on the venue\'s day; the venue\'s total is their sum) and the reports engine\'s sales, checks and covers (till.checks) and cash expected (till.days); each reader\'s group total equals the sum of the ledgers. The till is final or so far: on the venue\'s trading day the reader marks every channel so far.'],
          ['C3 Every venue', 'Every venue passed A1 to A7, A10 and A11 (there is no floor); the report names each one that did not.'],
          ['K1 Clock', 'Each base within 5 s of the runner at the start and the end. With a clock: bookings and the day closed on one date, on the weekday asked. Without: bookings on the next open day after the venue\'s date when they were made, and the day closed on that date, or the day before when the run started before the trading day turned.'],
          ['P1 Processes', 'Every base answered the probe and the health check at the end and served calls; with two or more, each venue\'s till and kitchen screen on different bases and its A5 passed, and with an online order placed on another base than the kitchen screen its A10 passed (a venue whose online orders placed were all on the kitchen screen\'s base is named on P1\'s row as online_not_tried, not failed); with three, the counter on a third.'],
          ['L1 Load figures', 'S4 part 2, every report with load. Every figure was gathered: calls timed, and every one of them in its minute; events per second, with at least one event accepted when the devices posted events; the conflicts of every venue made, the runner\'s lag over the service and the run; under a stack each API process\'s CPU and memory sampled at least twice; with --venue-address its figures. Each line fails on its own.'],
          ['L2 Thresholds', 'Each threshold the scenario sets is met; a figure the run does not have fails with the reason. With none set the row is skipped. When L3 fails, each failure is marked not the server\'s.'],
          ['L3 The runner kept up', 'The runner\'s event-loop lag p99 over the service is under 100 ms, and under 1% of parties and orders started more than 2 s late. When it fails, the run measured the runner, and the report says so.'],
        ]}
      />
      <P>
        The top-level A1 to A7, A10 and A11 hold when every venue&apos;s do (A10 and A11 hold trivially at a
        venue with no online or kiosk guests). Each venue keeps all of its mismatches; the top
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
        <Mono>sim/.runs/stack-&lt;name&gt;/api-&lt;port&gt;.log</Mono> on a stack). Under load (above x1, in
        waves, with <Mono>--venue-address</Mono> or thresholds, or with any 429 or 5xx) the failed line says so
        and the line before it gives L3: with the runner keeping up, the failures are where the server bent
        (429s, slow route groups, online orders the kitchen screen had not finished in time), so read{' '}
        <Mono>load</Mono> before the logs; with L3 failed the run measured the runner. The same seed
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
      <P>
        <Mono>load</Mono> (S4) is in every report. A latency is the time of the attempt that answered (a network
        retry is counted apart), and a percentile is the upper bound of its bucket, never past the slowest call.
        Accepted events are the ones the server took that were not duplicates; their mean is over each
        venue&apos;s service, from its start to its end, and the peak over any 10 s. The events after it,
        the kitchen&apos;s last rounds and the close that waits for every venue&apos;s service, are counted
        apart in <Mono>after_service</Mono>. <Mono>conflicts</Mono> counts each venue&apos;s open
        conflicts from its read-back. <Mono>runner</Mono> measures the runner itself: its event-loop lag over the
        service (<Mono>monitorEventLoopDelay</Mono> at a 10 ms tick, the tick taken off) and its late starts (a
        party or order that began more than 2 s of real time after its moment), so a slow figure can be told
        apart from a slow runner. The last stderr lines sum it up. From part 2 a saved report can be judged
        again against other thresholds with <Mono>recheckReport()</Mono> in <Mono>sim/lib/report.mjs</Mono>:
        L2 and L3 are worked out afresh from its <Mono>load</Mono>, the other rows kept as recorded.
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
        pass. <Mono>friday-small.json</Mono> (from S3a): three venues on a Friday from the Friday templates,
        the run started before 17:15; <Mono>friday-chain.json</Mono>: 50 venues, 8 set up at a time, 20 real
        minutes. The 50-venue Friday takes about 25 minutes from start to report (the service about 23 of
        them); measured on 4 cores and 16 GB, its three API processes reached about 430 MB each, the load
        average about 7 in set-up and under 4 in the service, about 80,000 calls; not tried on a smaller
        computer. Templates
        (<Mono>venues/small.json</Mono> with three tables more than S1&apos;s room, so walk-ins find a table on
        almost every plan, outstanding 267; <Mono>venues/busy.json</Mono> with two tills;{' '}
        <Mono>venues/friday-neighbourhood.json</Mono>, 12 tables and one till, and{' '}
        <Mono>venues/friday-high-street.json</Mono>, 14 tables and two tills, each with a counter, a kiosk and
        online guests; the high street is full at its peak, so its walk-in floor is 0, outstanding 277) are
        S1&apos;s scenarios without the chain&apos;s own keys (name, menu, real minutes, clock). A chain is
        refused past 100 venues, a template with a menu, a venue whose guests do not fit its block of addresses,
        or one whose plan passes the read-back caps (500 checks, 800 kitchen orders).
      </P>
      <P>
        Online guests (S3a): a template&apos;s <Mono>guests.online</Mono> (up to 250, the address block&apos;s
        online places) with an <Mono>online</Mono> block (<Mono>pay_at_venue</Mono> and{' '}
        <Mono>demo_fail</Mono> as shares, <Mono>basket</Mono> as the fewest and most dishes), and floors in{' '}
        <Mono>expect</Mono> (<Mono>min_online_orders</Mono>, <Mono>max_online_turned_away</Mono>). The chain&apos;s
        own <Mono>ordering</Mono> (<Mono>hours</Mono> as one to six [open, close] windows, <Mono>lead_time_mins</Mono>,{' '}
        <Mono>slot_interval_mins</Mono>) sets the hours on a Friday stack. Online orders are planned on forks of
        their own and their key is left off a plan without them, so every earlier scenario keeps its hash.
        Kiosk guests (S3a part 2): <Mono>guests.kiosk</Mono> with a <Mono>kiosk</Mono> block (<Mono>card</Mono>,{' '}
        <Mono>decline</Mono> and <Mono>retry</Mono> as shares, <Mono>basket</Mono>), <Mono>devices.kiosks</Mono>{' '}
        (0 to 4, one by default) and <Mono>expect.min_kiosk_orders</Mono>; also on forks of their own.
      </P>
      <P>
        From S4 a scenario may hold <Mono>load</Mono> (<Mono>arrivals_x</Mono>, a chain&apos;s{' '}
        <Mono>waves</Mono> as a list of <Mono>venues</Mono> and <Mono>after_mins</Mono>, the first at 0, and{' '}
        <Mono>thresholds</Mono>) and <Mono>extends</Mono>: one other scenario file inside{' '}
        <Mono>sim/scenarios/</Mono>, whose keys it starts from, its own in their place and its{' '}
        <Mono>load</Mono> its own; the result is checked as a whole. A loop, a second level or a file outside the
        folder is refused, and a template may hold neither key. Venues join the waves in venue order; those past
        the last wave&apos;s share join it.
      </P>

      <H3>In CI</H3>
      <P>
        The unit tests (<Mono>sim/test</Mono>) run on every pull request in <Mono>ci.yml</Mono>&apos;s Shared
        unit tests job. <Mono>.github/workflows/sim.yml</Mono> runs <Mono>s1-small.json</Mono> and{' '}
        <Mono>chain-small.json</Mono> at <Mono>--minutes 2</Mono> on the real clock every night on main (05:17
        UTC) and by hand (Run workflow, on main or a branch that has the file), never on pull requests, so it blocks no merge: Postgres 16
        and Redis 7 service containers, <Mono>local-api.sh start ci 3093 --fresh</Mono> with{' '}
        <Mono>PG_ADMIN_URL</Mono> and <Mono>REDIS_BASE_URL</Mono>, then both runs; a non-zero exit turns it red and the second still runs. The
        job summary has each scenario&apos;s result, seed and run id, and the artifact <Mono>sim-reports</Mono>{' '}
        both reports and the API&apos;s log for 14 days.
      </P>

      <H3>Limits</H3>
      <P>
        On the real clock bookings go on the venue&apos;s next open day and sales on today&apos;s trading day; a
        Friday stack puts both on one date, but its clock runs at real speed, so kitchen times are real seconds.
        An app-level clock per tenant, for a deployed environment, is the Deployed wave&apos;s (outstanding 222).
        Device prices are trusted, so A1 checks figures agree with the scenario, not the server&apos;s pricing.
        One kitchen screen a venue. Online orders are collection for asap only, accepted by themselves, paid at
        the venue or by the demo gateway (outstanding 269); the email totals are the group&apos;s (270). A kiosk
        order is plain dishes, taken away, paid by the test card machine or in cash at the counter (274); its
        waits in the report are the real milliseconds the server took for the guest ahead, not how long a
        guest would queue at a real kiosk (275). No
        modifiers, discounts, voids or refunds yet (S3b). The sampler&apos;s figures are every 5 s, and
        Postgres&apos;s memory counts its shared buffers once per backend (280). Outstanding items 220 to 230
        and 260 to 286 in{' '}
        <Mono>docs/claude/outstanding/sim.md</Mono>.
      </P>
    </section>
  )
}
