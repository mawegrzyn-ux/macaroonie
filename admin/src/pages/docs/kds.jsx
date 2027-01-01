// src/pages/docs/kds.jsx
// The Docs page's "Kitchen screens (KDS)" section. Docs.jsx gathers every file in this
// folder (except parts.jsx) and shows them by order, then id.
import { H2, H3, P, Mono, DataTable, InfoBox } from './parts.jsx'

export const id = 'kds'
export const label = 'Kitchen screens (KDS)'
export const order = 270

// ── KITCHEN SCREENS ────────────────────────────────
export function Section() {
  return (
    <section id="kds" data-doc="">
      <H2>Kitchen screens (KDS)</H2>
      <P>
        Migrations 168, 169 (kitchen flow), 177 (several kitchen flows), 182 (stations out of a flow), 183 (Splitters), 200 (Sleepers), 191 (kitchen printers), 207 (ticket colours, which 355 moved into screen designs and 356 dropped), 323 (prep times, Finish together Sleepers) and 355 (screen designs). Design in <Mono>docs/POS.md</Mono> section 9. A kitchen screen is a till device of
        kind <Mono>kds</Mono> (<Mono>pos_devices</Mono>, short code K1, K2 ...), linked with a one-time
        code like a till. The same app at <Mono>pos.&lt;domain&gt;</Mono> boots{' '}
        <Mono>pos/src/kitchen/KitchenApp.jsx</Mono> (lazy) when the device's kind is <Mono>kds</Mono>.
        Kitchen events live in the venue's <Mono>pos_events</Mono> log and go through the same sequencer,
        so the venue hub can run them later with no change.
      </P>
      <H3>Kitchen orders</H3>
      <P>
        <Mono>shared/pos/kitchen.js</Mono> is the one implementation of the kitchen's rules, run by the
        sequencer and by the screen. A kitchen order is a till check (id = check id) or an online order
        (id <Mono>web-&lt;orders.id&gt;</Mono>). <Mono>kitchenForCheckEvent()</Mono> turns till events
        (<Mono>KITCHEN_CHECK_EVENTS</Mono>: lines.sent, course.fired, line.voided, lines.moved,
        check.merged, table / name / covers / server / note changes) into kitchen orders;{' '}
        <Mono>applyKitchenEvent()</Mono> applies kitchen events and returns <Mono>{'{ ok, orders, log }'}</Mono>.
        Held courses and online orders with a <Mono>fire_at</Mono> wait (<Mono>isFired()</Mono>); orders
        untouched for <Mono>STALE_HOURS</Mono> (16) drop off.
      </P>
      <H3>The kitchen flow</H3>
      <P>
        Station kinds (<Mono>STATION_KINDS</Mono>): <Mono>prep</Mono> makes dishes, <Mono>expo</Mono>{' '}
        checks whole orders, <Mono>runner</Mono> takes them out, <Mono>board</Mono> is an order ready board
        (nothing to bump, never on a kitchen screen), <Mono>balance</Mono> a Splitter (called Balance box before migration 200), <Mono>sleeper</Mono> a Sleeper (migration 200) and <Mono>printer</Mono> a
        kitchen printer (migration 191: prints a dish once for each way into it, see Kitchen printers below and Till (POS) → Printing; nothing to bump,
        never on a kitchen screen, links out allowed; a venue with only printer boxes still has a kitchen,{' '}
        <Mono>KITCHEN_KINDS</Mono> in <Mono>services/kitchenSvc.js</Mono>). The flow is links{' '}
        <Mono>{'{ from: stationId | null (Orders in), to, targets: [{ kind, id }], exclude }'}</Mono>; targets are
        item, section, device (the till or kiosk it was sent from, migration 192), revenue_stream,
        order_type (an <Mono>order_types</Mono> id, migration 170) or default, and empty targets mean every
        dish. <Mono>exclude</Mono> (migration 204, All but some in the designer) turns the filter round:
        the link takes every dish none of its targets names (<Mono>isExcept()</Mono>: exclude with at least
        one target; with none it is a link for every dish, and the API saves it as one). From each node a
        dish takes every link whose filter names it most specifically (<Mono>linkRank()</Mono>: item 0,
        section 1, device 2, revenue stream 3, order type 4, an Except link that doesn&apos;t leave the dish
        out 5, every dish 6; ties all apply; links to kitchen printers are ranked only against other links to kitchen printers, so a printer for every dish still gets the dishes a more specific link sends to a station; a link with <Mono>always</Mono> (<Mono>kds_flow_edges.always</Mono> / <Mono>box_links[].always</Mono>, migration 255) is left out of the ranking and taken by every dish it matches, beside whatever the ranking picks; <Mono>flowProblems()</Mono> refuses it out of a Splitter and <Mono>tidyBalanceBox()</Mono> clears it;{' '}
        <Mono>nextStations()</Mono>). When a dish is sent, <Mono>itemRoute()</Mono> works out its whole way
        and stores it on the item as <Mono>{'route: { [node]: [the nodes before it, \'start\' = Orders in] }'}</Mono>{' '}
        (combo parts each get their own way, merged for the item), so a flow change only affects
        dishes sent after it. Stations left out of the config (switched off or deleted) are passed
        straight through; links to them are ignored, so the next most specific link applies.
      </P>
      <P>
        <strong>Several flows</strong> (migration 177): a venue has one or more named flows
        (<Mono>kds_flows</Mono>, each with its links and layout); one is in use,{' '}
        <Mono>pos_settings.kds_active_flow_id</Mono>, else the first by sort order
        (<Mono>activeFlowOf()</Mono> in <Mono>services/kitchenSvc.js</Mono>, <Mono>flowInUse()</Mono> in{' '}
        <Mono>shared/pos/kitchen.js</Mono>). The sequencer's kitchen config (<Mono>loadKitchenConfig()</Mono>)
        carries every flow the venue may use with its links at the venue, <Mono>{'flows: [{ id, name, links }]'}</Mono>{' '}
        in <Mono>loadFlows()</Mono> order (<Mono>flowsWithLinks()</Mono>: the own flows&apos; edges in one
        query, shared flows resolved), and never which one is in use.
      </P>
      <P>
        <strong>The flow in use is sequencer state</strong> (29 Nov 2026, no migration): the switch is the
        event <Mono>kitchen.flow_switched</Mono> <Mono>{'{ flow_id, by? }'}</Mono>, decided by the shared
        sequencer in order with every other event, so it counts from the next event wherever it is decided.
        The store&apos;s <Mono>venueState()</Mono> returns <Mono>{'flow: { id, switched_at, switched_by }'}</Mono>{' '}
        (the Postgres store reads <Mono>pos_settings</Mono> under the venue&apos;s lock, <Mono>flowState()</Mono>),
        and each event is decided with <Mono>withFlowInUse(context().kitchen, venueState().flow)</Mono>: the
        links of the flow in use as <Mono>cfg.flow</Mono> and its id as <Mono>cfg.flow_id</Mono> (a config with
        no <Mono>flows</Mono> list, a screen&apos;s or a test&apos;s, keeps its own <Mono>cfg.flow</Mono>).{' '}
        <Mono>decideFlowSwitch(e, ctx, current)</Mono> is the rule: a kitchen screen of the venue in{' '}
        <Mono>ctx.devices</Mono> with <Mono>can_switch_flow</Mono> not false (its name is who switched), or the
        server (<Mono>device_id</Mono> null, <Mono>payload.by</Mono>; a device&apos;s event naming{' '}
        <Mono>by</Mono> is refused as invalid); the flow one of <Mono>ctx.kitchen.flows</Mono> (else{' '}
        <Mono>flow</Mono>); a screen&apos;s switch more than <Mono>FLOW_SWITCH_STALE_MINS</Mono> (15) after its{' '}
        <Mono>client_at</Mono> is refused <Mono>stale</Mono>; a screen can&apos;t put in use a flow with no link
        from Orders in at the venue (<Mono>flow_empty</Mono>; Store tech can); a switch to the flow already in
        use is accepted with <Mono>changed: false</Mono> and writes the id down when it was only the first.
        A switch is decided at a venue whose kitchen is off too. switched_at is the event&apos;s own time
        (<Mono>received_at</Mono>: the cloud&apos;s now, the hub&apos;s decision time for an upload,{' '}
        <Mono>hubTime(hub_at)</Mono>). The store&apos;s <Mono>saveVenueState({'{ flow }'})</Mono> keeps it: the
        Postgres store writes <Mono>pos_settings.kds_active_flow_id</Mono> / <Mono>kds_flow_switched_at</Mono> /{' '}
        <Mono>_by</Mono> in the event&apos;s transaction (the admin&apos;s In use is that projection), the venue
        hub&apos;s copy its view state. A switch never touches dishes already sent: they keep{' '}
        <Mono>item.route</Mono>. <Mono>switchFlow(tenantId, venueId, flowId, {'{ device | by }'})</Mono>{' '}
        (Store tech, the screen&apos;s <Mono>PUT /pos-api/kitchen/flow</Mono>) checks the flow is the
        venue&apos;s (404), submits the event through <Mono>submitServerEvent()</Mono> (as the screen&apos;s
        when a device asked) and answers <Mono>{'{ flow_id, name, switched_at, switched_by, changed }'}</Mono>{' '}
        (403 for permission, 404 for flow, 422 otherwise); the push is <Mono>pos.seq</Mono> kinds kitchen, and
        every kitchen sync carries <Mono>flow</Mono> (<Mono>flowInUseNow()</Mono>: the first named). Writers
        that change the setting without an event only ever write down "the first" under the venue&apos;s
        lock: <Mono>pinActiveFlows()</Mono> (only while still NULL), the flows&apos; order, a venue&apos;s own new
        flow (own flows list first), and a shared flow&apos;s delete takes every venue&apos;s lock first.
      </P>
      <P>
        <strong>At the venue hub</strong>: <Mono>hubSync()</Mono> carries <Mono>flow</Mono> in its common block
        (read under the shared lock with <Mono>seq</Mono>); the mirror (<Mono>shared/pos/mirror.js</Mono>) keeps
        it as <Mono>base.flow</Mono>, its pending switches change <Mono>state.flow</Mono> on top,{' '}
        <Mono>revs.flow</Mono> moves the hub&apos;s <Mono>rev</Mono>, and its <Mono>kitchenSync()</Mono> answers{' '}
        <Mono>flow</Mono>. The hub&apos;s context has the flows but not the one in use, so its version
        doesn&apos;t change on a switch and <Mono>setContext()</Mono> never sends a pending dish another way.{' '}
        <Mono>follow()</Mono> (<Mono>hub/src/venue.js</Mono>) loads the set-up before it applies a{' '}
        <Mono>hubSync()</Mono> whose flow differs from <Mono>base.flow</Mono> (<Mono>sameFlow()</Mono>: id and
        switched_at), so a flow made or edited just before Use this flow now is there first, and tells{' '}
        <Mono>applyCloud(reply, {'{ setupReady }'})</Mono> whether that load worked. The mirror takes the
        cloud&apos;s flow into the base only when the set-up is ready and has it; otherwise the base keeps the
        flow it followed and the cloud&apos;s waits (<Mono>flowWaiting</Mono>, in the snapshot as{' '}
        <Mono>flow_waiting</Mono>; <Mono>cloudFlow</Mono> is the cloud&apos;s, <Mono>flowFollowed</Mono> the
        base&apos;s), tried again every round, so the hub never routes by "the first" for an id its set-up
        lacks, nor by a flow&apos;s links from before. The hub&apos;s own switch coming back is never held
        that way (<Mono>ownSwitchTaken()</Mono>: a kitchen screen&apos;s switch to that flow still pending at the
        hub whose id the reply lists as taken): the hub decided it with the set-up it has and already routes
        by it, so a set-up load failing just then (a timeout, a busy cloud) doesn&apos;t send the venue back
        to the old flow while the cloud routes by the new one. It is matched by the flow, not
        switched_at, which the cloud sets to its own time for a hub whose clock is ahead
        (<Mono>hubTime()</Mono>). A failed set-up load is kept apart from the round&apos;s
        error (<Mono>context_error</Mono>) and shows in the hub&apos;s status. A kitchen screen&apos;s switch the
        hub would refuse only for want of a newer set-up (<Mono>FLOW_SWITCH_SETUP_CODES</Mono>: flow,
        flow_empty, permission; asked with <Mono>mirror.switchNeedsSetup()</Mono>, the sequencer&apos;s own{' '}
        <Mono>decideFlowSwitch()</Mono> over the view, changing nothing) makes <Mono>takeEvents()</Mono> load
        the set-up first, for at most <Mono>SWITCH_SETUP_MS</Mono> (1.5 s: the screen gives the hub 2.5 s) and
        only while the cloud answered the last round, then decide it: the screens get a new flow, its links
        and Can switch the kitchen flow from the cloud at once (<Mono>pos.config</Mono>), the hub every 30 s.
        A hub older than <Mono>HUB_FLOWS_FROM</Mono> (1.3.0, <Mono>hubOlderThan()</Mono> in{' '}
        <Mono>hubFirstSvc.js</Mono>) is told <Mono>hub_first: false</Mono> (with <Mono>update_needed</Mono>) until
        it updates, which the cloud never asks for itself: <Mono>update_requested_at</Mono> installs past
        automatic updates off and a version held back after it kept stopping, so only Store tech&apos;s Update
        now sets it. The setup&apos;s hub rows carry <Mono>hub_first_from</Mono> (the version hub first waits
        for, else null) and Store tech says what will update it. Tickets: each pending event keeps the keys of the jobs the hub printed
        (<Mono>printJobKey()</Mono>, <Mono>shared/pos/printing.js</Mono>) and uploads them as{' '}
        <Mono>hub_jobs</Mono>; the cloud marks only those printed (<Mono>saveJobs()</Mono>,{' '}
        <Mono>opts.printedJobs</Mono>) and queues the jobs its own decision adds.
      </P>
      <P>
        <strong>Shared flows</strong> (migration 192): a flow with <Mono>kds_flows.venue_id</Mono> NULL is
        shared by every location. Its boxes are named stations, <Mono>boxes</Mono> jsonb{' '}
        <Mono>{'[{ id, name, kind }]'}</Mono>, and its links are <Mono>box_links</Mono> jsonb{' '}
        <Mono>{'[{ id, from: box id | null, to: box id, targets, exclude }]'}</Mono> (not{' '}
        <Mono>kds_flow_edges</Mono>). <Mono>resolveSharedFlow(flow, place)</Mono> in{' '}
        <Mono>shared/pos/kitchen.js</Mono> turns it into one location&apos;s links: each box is the
        location&apos;s station with the same <Mono>flowName()</Mono> (trimmed, spaces collapsed, lower case;
        the first of two), links touching a box the location lacks are left out (so the next closest link
        applies), and its revenue stream and device filters, stored by name, become the location&apos;s ids
        of those names (none: <Mono>{'{ kind, id: null }'}</Mono>, which matches no dish, so an Except link
        there leaves nothing out and stays an Except link, ranked as at the other locations). Dish, section and
        order type filters stay ids (the company&apos;s). It returns <Mono>{'{ links, matches, missing, differs }'}</Mono>{' '}
        (a station of a different kind works as its own kind there). <Mono>loadFlows()</Mono> lists a
        venue&apos;s own flows, then the shared ones (each by sort order); <Mono>loadFlow()</Mono> resolves a
        shared one at the venue (<Mono>flowPlace()</Mono>: its stations, revenue streams, tills and kiosks),
        so the sequencer, kitchen screens (<Mono>kdsConfig()</Mono>, flows with <Mono>shared</Mono>) and the
        test bench get ordinary links and nothing else changes. Because the flow in use falls back to the
        first, <Mono>pinActiveFlows()</Mono> writes each venue&apos;s flow in use down before shared flows
        are made, reordered or deleted; <Mono>ensureFlows()</Mono> makes Main flow only for a venue with no
        flows at all. <Mono>shareFlow(links, stations, names)</Mono> turns a venue&apos;s flow into a shared
        one (box id = station id, so the layout carries over; a duplicate name&apos;s links and filters on
        streams or tills that have gone are dropped, and an Except link left with none takes every dish; a
        shared flow copied to a venue does the same with the names the venue lacks),{' '}
        <Mono>boxProblems()</Mono> checks boxes (a name each,
        no two alike, a known kind).
      </P>
      <P>
        <strong>Sent from</strong> (migration 192): link filter kind <Mono>device</Mono> names the till or
        kiosk that sent the order (<Mono>pos_devices</Mono> of kind terminal | kiosk at the venue, by id; in
        a shared flow by name). <Mono>RANK</Mono>: item 0, section 1, device 2, revenue_stream 3,
        order_type 4, default 5. <Mono>itemFromLine()</Mono> passes the <Mono>lines.sent</Mono>{' '}
        event&apos;s <Mono>device_id</Mono> into the route target; online and GloriaFood orders have no
        device, so a device link never takes them. The test bench&apos;s Test order has a Sent from choice
        (<Mono>spec.device_id</Mono>, checked against <Mono>data.devices</Mono>).
      </P>
      <P>
        <strong>Setters</strong> (migration 203): a station of kind <Mono>setter</Mono> sets the order&apos;s status
        as a dish passes it. Like a board it is done as soon as a dish reaches it (<Mono>noBump()</Mono>), so dishes
        go straight on; no kitchen screen (not in <Mono>BUMP_KINDS</Mono>; Store tech drops it from screens when a
        station becomes one), bumps refused. Its name is the status: the API refuses a second Setter of the same
        name at a venue (<Mono>checkSetterName()</Mono>, case and spaces ignored, 409). Its look is in
        settings (<Mono>status_look</Mono> from <Mono>STATUS_LOOKS</Mono>, <Mono>status_colour</Mono>,{' '}
        <Mono>status_text</Mono> (empty = the name), <Mono>status_anim</Mono> from <Mono>STATUS_ANIMS</Mono>,{' '}
        <Mono>status_lamp</Mono> 1-3), read through <Mono>statusOf()</Mono>. <Mono>orderStatus(o, cfg, at)</Mono>{' '}
        is the Setter the order&apos;s live, fired dishes reached last (by <Mono>flowTimes().arrived()</Mono>), so it
        is worked out, never stored; <Mono>boardNumbers()</Mono> puts it on each entry as <Mono>status</Mono> when
        given <Mono>cfg</Mono> (<Mono>boardFor()</Mono> passes it for the all-orders feed and every board). The
        screen designer gets the list as <Mono>order_statuses</Mono> from <Mono>designerData()</Mono> (one per name,
        the first location&apos;s look).
      </P>
      <P>
        <strong>Sleepers</strong> (migration 200): a station of kind <Mono>sleeper</Mono> holds the dishes that
        reach it for <Mono>settings.delay_mins</Mono> (1-240, <Mono>SLEEP_MINS_MAX</Mono>; Zod in{' '}
        <Mono>StationSettings</Mono>), then passes them on by itself. Which dishes it holds is decided by the
        links into it like any station, so filters by order type, revenue stream, till, dish or section (or
        none) need nothing new; links out may have filters. It is time based: <Mono>flowTimes(item, cfg, at)</Mono>{' '}
        counts a Sleeper done at <Mono>wakes(id)</Mono> = arrived + delay, and only once <Mono>at</Mono> is that
        late (no <Mono>at</Mono>: not done), so the next station&apos;s <Mono>arrived()</Mono> is null until then
        and the screen, the bench and the board see the dish arrive as their clocks pass the time, with no event.{' '}
        <Mono>nodeState()</Mono> at the Sleeper is <Mono>sleeping</Mono>; <Mono>itemWhere()</Mono> includes it (so
        refusals say Still at it) and <Mono>itemSleeps()</Mono> gives <Mono>{'[{ station_id, until }]'}</Mono>;{' '}
        <Mono>stationTickets()</Mono> puts <Mono>sleeps</Mono> on each upcoming item (and leaves the Sleeper out of{' '}
        <Mono>where</Mono>) and <Mono>sleeping_until</Mono> on a ticket whose only dishes are asleep, and times
        the pass with <Mono>workSince()</Mono> (first arrival at a bump station, else the wake time) instead of{' '}
        <Mono>liveSince()</Mono>. A forced finish (the pass bumping dishes still on their way, an order set ready
        from outside) marks the Sleeper done too; a remake records the Sleepers already passed in{' '}
        <Mono>item.slept</Mono>, which pass straight through afterwards. No kitchen screen (<Mono>BUMP_KINDS</Mono>),
        bumps refused, never a Splitter&apos;s output. Kitchen printers after a Sleeper print through the minute
        sweep (<Mono>kitchenPrintsDue()</Mono> asks <Mono>printsDue()</Mono> with the time now, so a wake is
        printed within a minute). Order status only changes on events, so a dish whose way ends at a Sleeper
        (no station after it) makes no difference to when an order is ready. A shared flow&apos;s Sleeper box
        takes each location&apos;s own station of that name and its own minutes. Since migration 323 the wait
        is decided when a dish is fired and kept on it (<Mono>item.holds[sleeperId].secs</Mono>, see Finish
        together below): <Mono>wakes(id)</Mono> = arrived + that hold, so a Sleeper&apos;s minutes changed
        afterwards move no dish already sent (a dish kept before holds: the minutes as set now).
      </P>
      <P>
        <strong>Finish together</strong> (migration 323, 29 Nov 2026): a Sleeper with{' '}
        <Mono>settings.hold_mode</Mono> <Mono>together</Mono> (<Mono>HOLD_MODES</Mono> fixed | together; Zod in{' '}
        <Mono>StationSettings</Mono>, default fixed) holds a group of dishes so they finish together, at most{' '}
        <Mono>delay_mins</Mono>. The rule is in <Mono>shared/pos/kitchen.js</Mono>, run wherever dishes are made
        (the cloud&apos;s sequencer, the venue hub, the test bench): <Mono>decideHolds(group, order, cfg, at)</Mono>{' '}
        is called after <Mono>balanceTicket()</Mono> with the dishes <Mono>lines.sent</Mono> fires, a course{' '}
        <Mono>course.fired</Mono> fires, or a <Mono>kitchen.order_in</Mono> brings, and writes{' '}
        <Mono>{'item.holds[sleeperId] = { secs, finish, group, joins }'}</Mono> for each Sleeper on a dish&apos;s way that has no hold
        yet (a Fixed wait: <Mono>{'{ secs: delay_mins * 60 }'}</Mono>). <Mono>group</Mono> names the dishes decided
        together by the id of the first of them (line ids are unique, so groups stay apart through merges and moves);{' '}
        <Mono>joins</Mono> (only when there are any) lists the groups of the order&apos;s dishes still due behind that
        Sleeper when it was decided, the ones it finishes with (a dish already past its due time isn&apos;t one).{' '}
        <Mono>finishAfter(route, itemId, sid, cfg)</Mono>{' '}
        is the one definition of a dish&apos;s time to finish after a Sleeper: from the Sleeper along its way until the
        order&apos;s dishes meet (an expo or runner, a board, or the end), each prep station adds{' '}
        <Mono>prepTimeAt(cfg, station, item_id)</Mono> (<Mono>cfg.prep_times</Mono>) plus{' '}
        <Mono>extraSecs()</Mono> (<Mono>settings.extra_mins</Mono>, 0-<Mono>EXTRA_MINS_MAX</Mono> 60), in series they
        add, at a split the longer branch counts, other boxes add nothing; a prep station with no time for the dish
        gives <Mono>secs: null</Mono> (not held) and <Mono>missing</Mono>. Each dish waits the group&apos;s longest
        finish less its own; when the order has dishes still being made behind the Sleeper (a prep station after it
        not done, a kept finish), the group finishes with the latest of them (<Mono>expectedEnd()</Mono>: the later
        of its wake and <Mono>item.remade_at</Mono>, plus its kept finish) when that is later; capped at{' '}
        <Mono>delay_mins</Mono>; 0 for no prep time, and for a dish a Finish together Sleeper before this one holds
        already (<Mono>togetherBefore(route, sid, cfg)</Mono>: two in a row hold once, at the first). A Rush
        order&apos;s dish gets <Mono>secs: 0</Mono> with the hold it would have kept aside as{' '}
        <Mono>rush</Mono>. After that a hold only gets shorter. <Mono>wakeWaiting()</Mono> runs first in{' '}
        <Mono>refreshStatus()</Mono> (so with every status change: a bump, a tap, a void, a recall, a remake): at
        each Sleeper, group by group, a group&apos;s dishes still asleep with a Finish together hold go on by the latest
        of <Mono>expectedEnd()</Mono> over the still-cooking dishes of the group and of the groups it{' '}
        <Mono>joins</Mono>, and now + each asleep dish&apos;s finish (never later than kept). A group never waits for a
        group decided after it (a course fired later, a dish added later), and groups go after the ones they join,
        so a later group counts an earlier one&apos;s new times in the same event. A dish with nothing to make (a
        drink straight to a board) wakes in the event that bumps the last dish it waits for, and the order turns
        ready in that event: nothing else runs on a wake (the minute sweep only prints). A fired dish a group waits
        for that is not yet at the Sleeper leaves that group&apos;s holds alone. A Rush
        (<Mono>kitchen.priority</Mono> on, on the screen too, and a check merged or lines moved into a Rush order)
        runs <Mono>wakeHeld()</Mono>: a dish asleep there goes on now, one not there yet (an order for later, a dish
        on its way) gets <Mono>secs: 0</Mono> with its hold kept as <Mono>rush</Mono>; a dish with no hold yet (a
        course not fired) gets none (<Mono>decideHolds()</Mono> reads <Mono>o.priority</Mono> when it is fired).
        The Rush off (and dishes moved to an order that isn&apos;t a Rush) runs <Mono>restoreHeld()</Mono>: a{' '}
        <Mono>rush</Mono> hold comes back for a dish still not at the Sleeper; then <Mono>refreshStatus()</Mono>.
        Remakes keep <Mono>item.slept</Mono>; the pass&apos;s bump and an order set ready finish the Sleeper as before.
        Screens, the live view, boards, order status, printers (the minute sweep prints at the wake), the bench and
        dish times all read the kept hold through <Mono>flowTimes()</Mono>. A meal deal&apos;s way is its picks&apos;
        ways merged (<Mono>dishRoute(dish, target, cfg, picks)</Mono>, also what <Mono>itemFromLine()</Mono> and{' '}
        <Mono>itemFromOnline()</Mono> build through <Mono>pickRoute()</Mono>: a typed-in choice goes the deal&apos;s
        own way); it is held by its own item id&apos;s times at those stations (its parts&apos; are not used yet).
        Without an order (the designer&apos;s Check a dish, the prep times view) a deal&apos;s picks are every choice it
        offers: <Mono>dealPicks(item, {'{ itemsById, sectionItems }'})</Mono> over <Mono>stepChoices()</Mono>{' '}
        (<Mono>shared/combos.js</Mono>); the Store tech setup&apos;s <Mono>items</Mono> carry them as{' '}
        <Mono>picks</Mono> (<Mono>withDealPicks()</Mono> in <Mono>routes/posSetup.js</Mono>).
      </P>
      <P>
        <strong>Prep times</strong> (table <Mono>kds_prep_times</Mono>): <Mono>usedPrepSecs(row)</Mono> = set_secs, else
        learned_secs when <Mono>learned_n</Mono> &gt;= <Mono>PREP_LEARN_MIN</Mono> (10), else none.{' '}
        <Mono>loadKitchenConfig()</Mono> carries <Mono>prep_times</Mono> ({'{ [stationId]: { [itemId]: secs } }'}, the
        active prep stations&apos; used times, ordered for the hub&apos;s config version) only when a Sleeper in use is
        Finish together ({'{}'} otherwise), so the sequencer and the venue hub (its context is{' '}
        <Mono>sequencerContext()</Mono>) decide with it; <Mono>kitchenTestData()</Mono> gives the bench the same.
        Kitchen screens don&apos;t need it (they never fire dishes). <Mono>learnPrepTimes(tx, tenantId, venueId,{' '}
        {'{ now }'})</Mono> (<Mono>services/kitchenSvc.js</Mono>) is the median of <Mono>seconds_at_station</Mono> per
        station and dish over the last <Mono>PREP_LEARN_DAYS</Mono> (28) trading days of the venue, from rows{' '}
        <Mono>{"how IN ('tapped', 'alone') AND NOT voided"}</Mono> (<Mono>OWN_TIME_HOWS</Mono>, the index{' '}
        <Mono>kds_dish_times_own</Mono>), <Mono>part_index IS NULL</Mono>, <Mono>station_kind = 'prep'</Mono> at a
        station still prep at the venue; a pair with none left loses its learned time, a row with neither goes.{' '}
        <Mono>learnAllPrepTimes()</Mono> runs it for every venue with recent dish times (system mode to list them,
        each in its own <Mono>withTenant()</Mono>), from the background job <Mono>kitchen-prep-times</Mono>{' '}
        (<Mono>api/src/jobs/</Mono>, every 24 h, at midnight UTC). <Mono>prepTimesView()</Mono> answers the admin:
        stations, dishes, times, <Mono>reach</Mono> (the dishes the flow in use sends to each prep station, over
        every order type and stream; a meal deal by its picks, <Mono>dishRoute()</Mono>), <Mono>sleepers</Mono> (each
        Sleeper&apos;s dishes with their stations after it, <Mono>finish_secs</Mono>, <Mono>missing</Mono> and{' '}
        <Mono>before</Mono>, the Finish together Sleeper that holds the dish first, from <Mono>finishAfter()</Mono>{' '}
        and <Mono>togetherBefore()</Mono>) and <Mono>learn</Mono> (<Mono>at</Mono>: the latest{' '}
        <Mono>learned_at</Mono>; <Mono>own</Mono> / <Mono>timed</Mono>: the venue&apos;s dishes timed on their own,
        and all, at its prep stations in the window, not voided, not parts, so the card can say why nothing is
        learned). The admin refreshes the view (<Mono>[&apos;prep-times&apos;]</Mono>) after a station save, delete or
        reorder and after any flow save, switch or new stations, as both change it.{' '}
        <Mono>savePrepTimes()</Mono> checks every station is a prep station of the venue and every dish on one of
        the company&apos;s menus for it (own or every venue&apos;s), or saves nothing (422). Both writers of the table
        take the venue&apos;s prep times lock first (<Mono>lockPrepTimes()</Mono>:{' '}
        <Mono>{"pg_advisory_xact_lock(hashtext('prep:' || venue_id))"}</Mono>, until the transaction ends), so
        Learn now, the nightly job and a save never deadlock (learning upserts every row of the venue in one
        statement and then clears and deletes across it; a save upserts its pairs one by one): the second waits.
      </P>
      <P>
        The screens are in <Mono>admin/src/components/pos/KitchenPrepTimes.jsx</Mono>: <Mono>PrepTimesCard</Mono>{' '}
        (Store tech, Kitchen screens) and <Mono>SleeperDishes</Mono> (a Finish together Sleeper&apos;s window), on one
        query (<Mono>usePrepTimes()</Mono>). The page isn&apos;t in a disabled fieldset, so View users can pick a
        station and find a dish (<Mono>prep-station</Mono>, <Mono>prep-which</Mono>, <Mono>prep-find</Mono>); only
        the time boxes are off for them. The Your time boxes
        (<Mono>PrepTimeBox</Mono>) take the keyboard&apos;s own layout (<Mono>inputMode</Mono> text), as tablet number
        pads have no colon for 4:30. <Mono>learnStatus()</Mono> says when times were last learned or why nothing is
        (<Mono>prep-learn-status</Mono>), and <Mono>learnedNowWords()</Mono> what Learn now found{' '}
        (<Mono>prep-learned-now</Mono>).
      </P>
      <P>
        Kitchen printers print per way in (28 Nov 2026, no migration): <Mono>kitchenPrintJobs()</Mono> in{' '}
        <Mono>shared/pos/kitchenPrint.js</Mono> prints a dish once for each of its ways into a printer box
        (<Mono>item.route[sid]</Mono>, one per arrow), as the dish comes along it:{' '}
        <Mono>flowTimes().arrivedVia(sid, way)</Mono>, <Mono>START</Mono> = fired (<Mono>liveSince()</Mono>),
        another node = <Mono>done()</Mono> there (a bump, a Sleeper&apos;s wake, a pass-through box when reached).
        Ways that have come by the same run share that run&apos;s ticket (one per order, printer and kind, as
        before). Each way printed is kept in <Mono>{'item.printed_via = { [stationId]: { [way]: at } }'}</Mono>;{' '}
        <Mono>item.printed[sid]</Mono> stays the first print, which VOID reads (one VOID per printer when it printed
        on any way; a meal deal&apos;s VOID lists the parts on the ways that printed there, <Mono>printedWays()</Mono>:{' '}
        <Mono>printed_via[sid]</Mono>, plus <Mono>START</Mono> once its HOLD printed, every part for a record from
        before <Mono>printed_via</Mono>). HOLD and FIRE are only on the <Mono>START</Mono> way (<Mono>item.hold_printed</Mono>); a later
        way prints a plain ticket. A meal deal&apos;s parts print on the way they came by (<Mono>partsTo()</Mono>:
        the parts whose <Mono>p.route[sid]</Mono> holds a way printing now). An item with{' '}
        <Mono>printed[sid]</Mono> and no <Mono>printed_via[sid]</Mono> (printed before this change) counts every
        way as printed, so the minute sweep doesn&apos;t print open orders again. Only printing reads ways one by
        one: the printer&apos;s own <Mono>done()</Mono> is still the join (<Mono>arrived()</Mono> waits for every
        way), so a box after a printer, <Mono>orderStatus()</Mono>, <Mono>nodeState()</Mono> and the boards are
        unchanged. A remade dish doesn&apos;t print again on a way it already printed on. The designer&apos;s Check a
        dish says when each printer on the way prints (<Mono>printWays()</Mono> in <Mono>KitchenFlowPanels.jsx</Mono>,{' '}
        <Mono>flow-check-print</Mono>) from <Mono>printerPrints(route, sid, kindOf)</Mono> in{' '}
        <Mono>kitchenPrint.js</Mono>, the same rule worked out from the flow: each Splitter on the designer&apos;s
        way is decided every way it can be (<Mono>resolveBalances()</Mono>, as <Mono>balanceTicket()</Mono> keeps
        only the station it picks), each way in waits for Orders in, a bump or a Sleeper&apos;s wake (a box nobody
        bumps passes on what it waited for, so a way through a Setter comes with the way into it), and ways that
        wait for the same moments are one print. It returns{' '}
        <Mono>{'[{ if: { [splitterId]: [stationId] } | null, prints: [[[id]]] }]'}</Mono>; tests in{' '}
        <Mono>kitchenPrint.test.mjs</Mono> check it against the tickets <Mono>kitchenPrintJobs()</Mono> prints. It
        can&apos;t know the order of bumps: a pass bump that also finishes an earlier station&apos;s dish brings both
        of their ways at once, one print where Check a dish says two.
      </P>
      <P>
        A printer box&apos;s own ticket design and slips (28 Nov 2026, no migration): a printer box&apos;s{' '}
        <Mono>settings.design_id</Mono> is one of the company&apos;s kitchen designs (<Mono>print_designs</Mono>);
        null or absent = the venue&apos;s kitchen design (<Mono>print_design_uses</Mono>). The station routes
        (<Mono>POST /api/pos/venues/:id/kds-stations</Mono>, <Mono>PATCH /api/pos/kds-stations/:id</Mono>,{' '}
        <Mono>StationSettings</Mono> in <Mono>routes/posSetup.js</Mono>) refuse another company&apos;s id, a receipt
        design or an id that is nothing (<Mono>checkStationDesign()</Mono>, 422). <Mono>loadKitchenConfig()</Mono>{' '}
        (<Mono>services/kitchenSvc.js</Mono>) loads the boxes&apos; designs through <Mono>printerDesigns()</Mono>,
        which calls <Mono>designLayouts(tx, tenantId, venueId, ids, {'{ kind: \'kitchen\' }'})</Mono> in{' '}
        <Mono>services/printDesignSvc.js</Mono>, the one loader <Mono>printLayouts()</Mono> also uses (the
        venue&apos;s words and hidden blocks applied the same way). A box with one gets{' '}
        <Mono>cfg.stations[id].ticket_layout</Mono>; one whose design is gone (deleted, not a kitchen design,
        another company&apos;s) gets <Mono>settings.design_id</Mono> null and prints the venue&apos;s{' '}
        <Mono>cfg.ticket_layout</Mono>. The venue hub decides with the same config (<Mono>sequencerContext()</Mono>,{' '}
        <Mono>GET /pos-api/hub/context</Mono>), and <Mono>kitchenTestData()</Mono> carries the same layouts for the
        test bench (<Mono>cfg()</Mono> in <Mono>shared/pos/kitchenBench.js</Mono>). <Mono>kitchenPrintJobs()</Mono>{' '}
        draws each box&apos;s tickets with <Mono>printerLayout(cfg, sid)</Mono> (its own, else the venue&apos;s, else
        built in) and splits each (order, box, kind) ticket with <Mono>kitchenSlips(send, layout)</Mono>{' '}
        (<Mono>shared/pos/tickets.js</Mono>) when the layout&apos;s <Mono>print_as</Mono> is <Mono>dish</Mono> (a
        slip per dish line) or <Mono>each</Mono> (a slip per portion, qty 1): one job per slip, titled{' '}
        <Mono>{'Order 12 · slip 2 of 5'}</Mono> (<Mono>Fire</Mono> / <Mono>Void</Mono> in front as before), each
        slip with the send&apos;s header and its dish&apos;s course heading. The count is the slips of that order,
        box, kind and run: a later run (a fired course, a dish added, another way in such as the pass&apos;s bump)
        counts its own from 1. HOLD, FIRE and VOID split the same way; an ALLERGY UPDATE (kind{' '}
        <Mono>allergy</Mono>) stays one ticket. A meal deal is one slip, or one per meal, with the parts on its
        ways (<Mono>partsTo()</Mono>). What was printed is still kept per dish (<Mono>printed_via</Mono>), so a
        slip is never printed twice. Deleting a design (<Mono>DELETE /api/pos/print-designs/:id</Mono>) takes
        it off the boxes using it (<Mono>settings - &apos;design_id&apos;</Mono>); the design&apos;s{' '}
        <Mono>used_at</Mono> lists them (<Mono>{'{ use: \'station\', station_id, station_name }'}</Mono>). Store
        openings copy <Mono>kds_stations</Mono> with <Mono>copyTable()</Mono> (<Mono>storeSetup.js</Mono>):{' '}
        <Mono>design_id</Mono> names a company-wide row the new venue shares, so the id is kept as it is; shared
        flows carry no station settings (a box made from one with Add it has none). Admin: Ticket design in{' '}
        <Mono>StationModal</Mono> (<Mono>station-design</Mono>, <Mono>station-design-note</Mono>; its save and
        delete refresh <Mono>{"['print-designs']"}</Mono> as well as the setup, since <Mono>used_at</Mono> there
        names the boxes),{' '}
        <Mono>useKitchenDesigns()</Mono> / <Mono>printerDesignOf()</Mono> / <Mono>printAsWords()</Mono> in{' '}
        <Mono>KitchenFlow.jsx</Mono> (the printer note&apos;s <Mono>flow-printer-design</Mono>). Tests: the slip
        tests in <Mono>shared/pos/test/kitchenPrint.test.mjs</Mono>, the last test in{' '}
        <Mono>api/test/kitchen-printers.test.mjs</Mono>.
      </P>
      <P>
        <strong>Splitters</strong> (migration 183; the kind stays <Mono>balance</Mono>, and the code keeps the balance names: <Mono>balanceTicket()</Mono>, <Mono>kds_balance_turns</Mono>): a station of kind <Mono>balance</Mono> shares work
        between the stations it links to (prep, expo or runner only, links out without filters:{' '}
        <Mono>flowProblems()</Mono>; fewer than two is a warning). <Mono>itemRoute()</Mono> still walks
        through it (so Check a dish shows both); <Mono>resolveBalances(route, cfg, pick)</Mono> then takes
        each box out of a dish&apos;s way, keeping only the picked station and what follows it
        (<Mono>collapseBalance()</Mono>, also used by the tests). <Mono>balanceTicket(items, cfg, at)</Mono>{' '}
        decides every box on the dishes one event sends or fires, upstream boxes first
        (<Mono>routeBoxes()</Mono>: the boxes on the dishes&apos; own ways, with each box&apos;s stations from the
        ways too, <Mono>routeOutputs()</Mono>, so a held course fired after a switch of the flow is shared the
        way it was sent; dishes whose ways give a box different stations are shared separately), changing their ways in place: by default the whole ticket goes to the
        output with the lowest <Mono>stationLoad()</Mono> (every fired dish on its way to that station not
        yet done, counted with the box&apos;s <Mono>settings.pieces</Mono>, the same member shape and{' '}
        <Mono>memberCount()</Mono> as On order counts; a dish no member names counts its quantity), a tie
        going to the first after the box&apos;s last pick. With <Mono>settings.split_above = N</Mono> and
        more than N pieces of the ticket reaching the box, each unit (a dish line, or a meal deal part; the
        deal&apos;s own options count with its first part there; <Mono>unitPieces()</Mono>) goes, biggest
        first, to the output with the lowest load plus what this ticket already put there, ties taking
        turns; a line&apos;s quantity is never split. A meal deal&apos;s way is its parts&apos; ways merged.
        It runs in <Mono>lines.sent</Mono> (held lines keep the box until <Mono>course.fired</Mono>{' '}
        decides them) and <Mono>kitchen.order_in</Mono> (online and GloriaFood orders, later ones too). The sequencer gives
        those events <Mono>cfg.balance = {'{ open, last, picks }'}</Mono> through the store&apos;s{' '}
        <Mono>loadOpenKitchenOrders()</Mono> / <Mono>loadBalanceTurns()</Mono> and saves{' '}
        <Mono>picks</Mono> with <Mono>saveBalanceTurns()</Mono> (<Mono>kds_balance_turns</Mono>); the test
        bench keeps both in memory. A box is never on a kitchen screen (<Mono>BUMP_KINDS</Mono> everywhere
        stations are listed for screens), refuses bumps, and is passed straight through by{' '}
        <Mono>flowTimes()</Mono> like a board. Making a station a box drops its links to non-bumping
        stations and its links&apos; filters (<Mono>tidyBalanceBox()</Mono>); pieces must name the
        tenant&apos;s dishes.
      </P>
      <P>
        <strong>Splitter modes</strong> (no migration: settings jsonb). <Mono>settings.share_mode</Mono>{' '}
        (<Mono>SHARE_MODES</Mono>: <Mono>pieces</Mono> | <Mono>speed</Mono>) and the busy order type rule{' '}
        <Mono>rush_type_id</Mono> / <Mono>rush_count</Mono> (1 to <Mono>RUSH_COUNT_MAX</Mono> 99, default 5) /{' '}
        <Mono>rush_station_id</Mono> (both ids or neither; off = no type). <Mono>balanceTicket(items, cfg, at, ko)</Mono>{' '}
        now takes the kitchen order (its <Mono>type</Mono>; the three call sites pass it) and picks the
        output with the lowest score, <Mono>(load + pieces added) x pace</Mono>, a tie (within 1e-6) to the
        first after the last pick. Pace is 1 everywhere for <Mono>pieces</Mono> (so it is the old rule);
        for <Mono>speed</Mono> it is <Mono>stationPace(orders, stationId, members, cfg, at)</Mono> over{' '}
        <Mono>cfg.balance.recent</Mono> (else <Mono>open</Mono>): seconds per piece over the station&apos;s
        last <Mono>PACE_TICKETS</Mono> (8) bumps in the <Mono>PACE_MINUTES</Mono> (30) before{' '}
        <Mono>at</Mono>, each counted from the later of its <Mono>started_at</Mono> and the station&apos;s
        bump before it (queueing time isn&apos;t counted twice), pieces by <Mono>piecesAt()</Mono> (the
        same count as <Mono>stationLoad()</Mono>), recalled bumps left out, null with fewer than two
        bumps, never under 1 s a piece; unknown paces take the others&apos; average (<Mono>fillPaces()</Mono>).
        The busy rule (<Mono>busyTypeStations()</Mono>) applies when the box links to{' '}
        <Mono>rush_station_id</Mono> and has two or more outputs: <Mono>typeWaiting()</Mono> counts
        open orders of the type (not the order itself) with a live dish active or upcoming at any output,
        plus one when the order is of that type; at <Mono>rush_count</Mono> or more the order&apos;s
        tickets may go only to the rush station (type) or only to the others (any other order), big
        tickets shared among those. The sequencer adds <Mono>recent</Mono> only when a box uses{' '}
        <Mono>speed</Mono>, from the store&apos;s <Mono>loadRecentKitchenOrders(PACE_MINUTES * 2)</Mono>{' '}
        (kds_orders of any status changed in that many minutes, bounded by <Mono>created_at</Mono> for
        the index); the test bench passes its own orders. API: <Mono>StationSettings</Mono> (refine: type
        and station together), <Mono>checkSplitterRule()</Mono> (the tenant&apos;s order type; a bumping
        station of the venue, not the box; other kinds keep no Splitter settings),{' '}
        <Mono>dropBusyStation()</Mono> clears the rule from Splitters when its station is deleted or stops
        bumping. <Mono>flowWarnings()</Mono> warns when a box&apos;s rule names a station it doesn&apos;t
        link to (the flow PUT now loads station settings for it). Admin: <Mono>StationModal</Mono>{' '}
        (How it shares, <Mono>BusyTypeRule</Mono> with <Mono>linkedFrom()</Mono> putting linked stations
        first), the station row, and <Mono>balanceRule()</Mono> / <Mono>busyRule()</Mono> in{' '}
        <Mono>kitchenWords.js</Mono> (box note, link panel, Check a dish).
      </P>
      <P>
        <strong>Flow timers</strong> (migration 265, 22 Nov 2026): <Mono>kds_flows.timers</Mono> jsonb, each
        a start (<Mono>start</Mono> = when the dish went live, or a station / box: when the dish reached it or
        was done there, <Mono>flowTimes()</Mono>) and an end (a prep, expo or runner station / box: the dish&apos;s
        tap there, <Mono>item.done[to]</Mono>), per dish or per ticket, with a target. The rules are{' '}
        <Mono>shared/pos/kitchenTimers.js</Mono>: <Mono>normaliseTimers()</Mono>, <Mono>timerProblems()</Mono>{' '}
        (blocks saving; the designer shows the same list), <Mono>resolveTimers()</Mono> (a shared flow&apos;s box
        ids to the venue&apos;s station ids through <Mono>resolveSharedFlow().matches</Mono>),{' '}
        <Mono>timerSpan()</Mono> (one dish: only when its route has both points with the start before the end,
        not voided, tapped at the end) and <Mono>timerResults()</Mono> / <Mono>summarise()</Mono> (count, average,
        median and p90 as Postgres&apos;s percentile_cont, max, on time, the five slowest). Results are worked
        out after the fact by <Mono>kitchenTimers()</Mono> (kitchenSvc) from <Mono>kds_orders.state</Mono> for
        the kitchen report and Pepper&apos;s <Mono>kitchen_report</Mono>; nothing in the sequencer, the kitchen
        screens or the venue hub reads them, and no event or log row changed. Copies carry timers the way
        they carry links (a venue&apos;s flow shared keeps them, box id = station id; a shared flow copied to a
        venue keeps those whose boxes match); the store setup copy remaps their ids like any jsonb. The
        designer draws them as dotted violet arrows in lanes under the boxes (<Mono>timerPath()</Mono> in{' '}
        <Mono>KitchenFlow.jsx</Mono>), apart from the solid links and the dashed wire being dragged.
      </P>
      <P>
        <strong>Stations out of a flow</strong> (migration 182): <Mono>kds_flows.off_station_ids</Mono>{' '}
        (uuid[], default empty) are the venue&apos;s stations a flow leaves out. The designer doesn&apos;t
        draw them (Add a box lists them first) and{' '}
        <Mono>PUT /api/pos/kds-flows/:id</Mono> refuses a link to or from one (422 &quot;X is out of this
        flow: put it back before linking it&quot;) and any id that isn&apos;t one of the venue&apos;s stations,
        so routing needs no change: with no link reaching it, <Mono>itemRoute()</Mono> never sends a dish
        there, and the kitchen screen&apos;s flow list (<Mono>station_ids</Mono>, from the links) leaves it
        out. <Mono>flowWarnings()</Mono> is given only the stations in the flow, so an out station
        isn&apos;t reported as off every dish&apos;s way. Copying a flow copies the list; ids of stations
        deleted later are ignored when read. A station out of every flow is simply never reached; it
        keeps its screens and settings.
      </P>
      <P>
        A dish <em>arrives</em> at a node when every node before it is done (<Mono>flowTimes()</Mono>;{' '}
        <Mono>item.reset[node]</Mono> moves the arrival on after a remake) and is <em>done</em> there when
        that station bumps it (<Mono>item.done[node]</Mono>); a board is done when reached.{' '}
        <Mono>nodeState()</Mono> gives held | upcoming | active | done | voided. Prep stations bump only
        arrived dishes; an expo or runner with <Mono>show_upcoming</Mono> (default on for expo) also
        finishes dishes still at earlier stations. Undoing a dish or bringing a bump back is refused with{' '}
        <Mono>moved_on</Mono> once a later station has done it. A remake at a prep station clears that
        station and everything after it; at an expo or runner it starts the dish again from Orders in.
      </P>
      <P>
        <strong>The packing check</strong> (no migration: kitchen order state and station settings). At an
        expo or runner (<Mono>isOrderLevel()</Mono>) a tap sends <Mono>kitchen.item_checked</Mono>{' '}
        <Mono>{'{ order_id, station_id, item_id, checked }'}</Mono> instead of <Mono>kitchen.item_done</Mono>:
        it sets or clears <Mono>item.checked[stationId]</Mono> (the time) and changes nothing about where the
        dish is, so the ticket stays until READY / DONE (<Mono>kitchen.bumped</Mono>). Refused at prep
        stations (<Mono>station</Mono>: they mark dishes done), for voided and held dishes, dishes not on
        their way to the station, dishes already done there (<Mono>nothing</Mono>: Prev brings the ticket
        back), the same value twice (<Mono>nothing</Mono>) and, without <Mono>show_upcoming</Mono>, a dish still
        at an earlier station (<Mono>upcoming</Mono>). Ticking a dish that is still upcoming marks it done at
        every station before (<Mono>finishBefore()</Mono>: it is in front of the pass), without a bump
        record there. With the station setting <Mono>bump_when_checked</Mono> (default false;{' '}
        <Mono>STATION_DEFAULTS</Mono>, <Mono>StationSettings</Mono>, expo / runner only in the admin), the tick
        that leaves every dish the station would bump (<Mono>bumpable()</Mono>) ticked runs the same bump as
        READY (<Mono>bumpStation()</Mono>, now shared with <Mono>kitchen.bumped</Mono>) with{' '}
        <Mono>by_items: true</Mono> on the bump record and a <Mono>kds_log</Mono> bump row. Ticks go with a
        remake (<Mono>delete item.checked</Mono>) and when the dish is sent back before the station: an
        undone dish or a recalled bump at an earlier station clears the ticks at every station after it
        (<Mono>untickAfter()</Mono>), so a stale tick never counts towards the last-tick bump. Recalling the
        pass&apos;s own bump keeps its ticks. <Mono>stationTickets()</Mono> gives each item{' '}
        <Mono>ticked</Mono> and each ticket <Mono>ticked</Mono> (a count) and <Mono>all_ticked</Mono>{' '}
        (every dish to bump there, active or upcoming with <Mono>show_upcoming</Mono>, ticked); the screen
        shows CHECKED and the All ticked off top. (A meal deal&apos;s parts one by one: next paragraph.) Devices still on an older copy of the app send{' '}
        <Mono>kitchen.item_done</Mono> at the pass, which keeps working (done, and the last one bumps).
      </P>
      <P>
        <strong>A meal deal&apos;s parts one by one</strong> (no migration: kitchen order state).{' '}
        <Mono>kitchen.item_done</Mono> and <Mono>kitchen.item_checked</Mono> take an optional{' '}
        <Mono>parts</Mono> (1 to 60 places in <Mono>item.parts</Mono>, checked by{' '}
        <Mono>kitchenEventProblem()</Mono>). The parts a station shows come from{' '}
        <Mono>stationPartIndexes()</Mono> in <Mono>shared/pos/kitchen.js</Mono>: at a prep station the parts
        routed to it (<Mono>part.route[station]</Mono>), at the pass and runners every part; naming another
        part is refused with code <Mono>parts</Mono> (&quot;Fries isn&apos;t made at Grill&quot;), and so is{' '}
        <Mono>item_done</Mono> with parts at the pass (code <Mono>station</Mono>: it ticks parts off). Parts
        done or ticked off are kept in <Mono>item.part_ticks[stationId]</Mono>{' '}
        <Mono>{'{ [index]: when }'}</Mono> until the last of the station&apos;s parts is named: that event
        counts as the whole dish (done, with the bump the last dish of a ticket makes; or ticked off, with the
        last-tick bump under <Mono>bump_when_checked</Mono>) and drops the part ticks, so they are always
        some, never all, of a station&apos;s parts, and the dish still moves on as one. A BUMP (or READY) with
        parts half ticked keeps them beside the finished dish, so Prev brings the ticket back with them as they
        were; while the dish is done or ticked off there it counts as every part ticked. Undoing a part of a
        dish not yet done takes just that part off; undoing a part of a dish done (or ticked off) there
        undoes the dish and keeps its other parts ticked, at the dish&apos;s time; undoing the whole dish, a
        remake (<Mono>kitchen.remake</Mono>) and the dish sent back to an earlier station (
        <Mono>untickAfter()</Mono>) drop them. A part tick isn&apos;t a dish ticked: tickets count only whole
        dishes, so CHECKED waits for every part. <Mono>stationTickets()</Mono> gives each item&apos;s{' '}
        <Mono>parts</Mono> with <Mono>index</Mono> and <Mono>ticked</Mono> (all of them once the dish is
        done or ticked off there) and <Mono>parts_ticked</Mono>; <Mono>partRows()</Mono> groups them as the
        screen shows them (<Mono>countParts()</Mono>: &quot;2 x Ketchup pot&quot; once, with both places as{' '}
        <Mono>indexes</Mono>, ticked when all are). Kitchen screen: each part row is its own 48 px target (
        <Mono>kds-part-row</Mono>, <Mono>data-parts</Mono>, <Mono>data-ticked</Mono>, <Mono>kds-part-tick</Mono>)
        sending <Mono>itemDone()</Mono> / <Mono>itemChecked()</Mono> in <Mono>pos/src/kitchen/store.js</Mono>{' '}
        with the row&apos;s indexes; the dish row shows <Mono>kds-parts-count</Mono> (1/3) while some are
        ticked. The test bench applies the same events. Tests:{' '}
        <Mono>shared/pos/test/kitchenParts.test.mjs</Mono>, <Mono>api/test/kitchen-parts.test.mjs</Mono>.
      </P>
      <H3>Screen designs (17 Dec 2026, migrations 355 and 356)</H3>
      <P>
        How tickets look on the kitchen screens is a <strong>screen design</strong>, the group&apos;s, in{' '}
        <Mono>kds_designs</Mono> (migration 355; name 1-60 unique ignoring case, <Mono>look</Mono> jsonb,{' '}
        <Mono>is_default</Mono> at most one per tenant, <Mono>version</Mono> one more on every save,{' '}
        <Mono>updated_by</Mono> the email; RLS forced; no seed: the first design made is the default; at most{' '}
        <Mono>KDS_DESIGNS_MAX</Mono> 20). The venue&apos;s own ticket colours (<Mono>pos_settings.kds_colours</Mono>,
        migration 207) are gone (migration 356). A screen draws its own pick (<Mono>pos_devices.settings.kds_design_id</Mono>,
        set in the screen&apos;s window, checked by <Mono>checkKdsDesign()</Mono>: see the till docs), else the
        default, else the Standard look: <Mono>lookFor(config, deviceSettings)</Mono>, the one rule.
      </P>
      <P>
        <Mono>shared/pos/kitchenLook.js</Mono> (kitchen, public) is the one implementation of a look:{' '}
        <Mono>{'{ v: 1, colours: { states, sections: [{ name, colour }] }, head: { number, covers, server, promised, source }, body: { seats, elsewhere, route_lines }, course_bands, type_edge }'}</Mono>.{' '}
        <Mono>normaliseKitchenLook()</Mono> keeps only those keys (switches booleans, else on; the two extras
        else off), so what <Mono>NEVER_HIDDEN</Mono> lists has no switch and no client can hide it;{' '}
        <Mono>LOOK_SWITCHES</Mono> (the words for each switch), <Mono>LOOK_PRESETS</Mono> (standard,
        high_contrast, colour_blind: the 16 state colours only) with <Mono>applyPreset()</Mono>,{' '}
        <Mono>screenLook(look, sections)</Mono> (section names to section ids, as screens draw them),{' '}
        <Mono>lookProblems(look)</Mono> (warnings only: section_name and option under 3 to 1, number_hidden;
        none refuses a save) and <Mono>courseBand()</Mono>. <Mono>shared/pos/kitchenColours.js</Mono> keeps
        the colours: <Mono>KITCHEN_COLOURS</Mono> 16 keys in groups dish, head, timer, band (note, allergy) and
        option (option_removed, option_added: <Mono>words: true</Mono>, the words&apos; colour on a white chip),
        each with its standard <Mono>bg</Mono>, <Mono>ink</Mono> and <Mono>dim</Mono>;{' '}
        <Mono>ticketColours()</Mono>; <Mono>inkOn(hex)</Mono> picks black or white words by WCAG contrast (4.58
        to 1 or better on any colour; <Mono>kitchenLook.test.mjs</Mono> proves 4.5 over all 4096 #rgb colours);{' '}
        <Mono>sectionColour()</Mono>, <Mono>sectionColoursById()</Mono>, <Mono>sectionKey()</Mono>.
      </P>
      <P>
        <strong>Routes</strong> (<Mono>api/src/routes/kitchenDesigns.js</Mono>, prefix <Mono>/api/pos</Mono>,
        pos_setup view to read, manage to change): <Mono>GET /kds-designs</Mono> gives{' '}
        <Mono>{'{ designs: [{ id, name, look, is_default, version, updated_by, updated_at, used_on: { screens: [{ id, name, venue_id, venue_name, own }], venues } }], section_names, max }'}</Mono>{' '}
        (<Mono>screensOnDesigns()</Mono>: a screen with no pick or a gone pick is on the default with own
        false; <Mono>designSectionNames()</Mono>: every section name of the group once).{' '}
        <Mono>POST /kds-designs</Mono> <Mono>{'{ name, copy_from? }'}</Mono> (201; 422 code max or name; 404 for a
        copy_from not the tenant&apos;s; the group&apos;s first is the default and tells its screens).{' '}
        <Mono>PUT /kds-designs/:id</Mono> <Mono>{'{ name, look, version }'}</Mono>, the whole design (rule 13),
        answers the view with <Mono>problems</Mono>; an older version is 409 code stale with{' '}
        <Mono>updated_by</Mono>, <Mono>updated_at</Mono> and <Mono>version</Mono>.{' '}
        <Mono>PUT /kds-designs/:id/default</Mono> (clear, then set: the partial unique index can&apos;t be
        deferred). <Mono>DELETE /kds-designs/:id</Mono>: 422 code default, or in_use with the screens named.
        New, copy, make default and delete take the tenant&apos;s advisory lock; a save relies on its version.
        After the commit a write that changes what screens draw sends <Mono>pos.config</Mono> to the venues of
        the screens on the design (and for the default, those with no pick); new, copy and delete send nothing.
      </P>
      <P>
        <strong>Screens</strong>: <Mono>kdsConfig()</Mono> sends <Mono>looks</Mono>{' '}
        <Mono>{'{ [id]: { id, name, look } }'}</Mono> (each in screen form, sections by the venue&apos;s{' '}
        <Mono>venueSections()</Mono>, published and draft names) and <Mono>look_default</Mono>; the config
        version covers them. <Mono>KitchenApp.jsx</Mono> draws <Mono>lookFor(config, device.settings)</Mono>:
        rows, tops, the timer, the note and allergy bands, option chips, the switches, course bands (a fired
        course&apos;s header in its <Mono>#rrggbb</Mono> colour; held stays grey) and the type edge
        (<Mono>orderTypeLook().bg</Mono>, the badge&apos;s colour). The order&apos;s allergy line{' '}
        (<Mono>kds-allergy</Mono>) is first under the top at <Mono>text.item</Mono>; a dish&apos;s allergies
        (<Mono>kds-item-allergy</Mono>) are first under its name at <Mono>text.item</Mono>, between ItemRow&apos;s
        two dim wrappers, so a ticked, on its way or held dish never fades them. The test bench, the live view
        and the hub&apos;s kitchen screens get the same config.
      </P>
      <P>
        <strong>Admin</strong>: <Mono>components/pos/KitchenDesigns.jsx</Mono>, the Designs tab of Store
        tech → Kitchen screens (<Mono>?part=designs</Mono>; <Mono>useScreenDesigns()</Mono>, query <Mono>[&apos;kds-designs&apos;]</Mono>; not{' '}
        <Mono>useKitchenDesigns()</Mono> in KitchenFlow.jsx, which is the printed ticket designs), and{' '}
        <Mono>pages/KitchenDesigner.jsx</Mono> at <Mono>/pos/kitchen-designs/:id</Mono> (lazy in{' '}
        <Mono>routes/kitchen.jsx</Mono>, no menu record): <Mono>DesignerBar</Mono> and <Mono>useUndo()</Mono> from{' '}
        <Mono>components/layout/designer.jsx</Mono>, the settings in a <Mono>ReadOnlyFieldset</Mono> for View,
        one Save with the version (a 409 offers Show theirs, which loads the stored design, and Save as), Save as (POST, then PUT the
        draft into it, then open it with the preview&apos;s venue, screen, station and view in the navigation&apos;s
        state, as the shell remounts a page whose path changes), and the office&apos;s leave question{' '}
        (<Mono>useUnsavedWork()</Mono>) while there are changes. <Mono>ScreenModal</Mono> in{' '}
        <Mono>KitchenSection.jsx</Mono> has the Design pick; its hand-built <Mono>body()</Mono> sends{' '}
        <Mono>kds_design_id</Mono> with the other settings (the PATCH replaces them), and its save and remove
        invalidate <Mono>[&apos;kds-designs&apos;]</Mono> too, as each design&apos;s Used on changes. Tests:{' '}
        <Mono>api/test/kitchen-designs.test.mjs</Mono>, <Mono>shared/pos/test/kitchenLook.test.mjs</Mono>,{' '}
        <Mono>kitchenColours.test.mjs</Mono>. Report decision: settings, in <Mono>catalogue/kitchen.js</Mono>.
      </P>
      <P>
        <strong>The preview</strong>: the designer asks <Mono>POST /api/pos/venues/:venueId/kitchen-test</Mono>{' '}
        and frames its link with <Mono>&amp;look=1</Mono> (<Mono>framedPreview()</Mono> in{' '}
        <Mono>routes/posSite.js</Mono> lets the platform&apos;s hosts frame it). <Mono>pos/src/kitchen/Bench.jsx</Mono>{' '}
        reads <Mono>look=1</Mono> and renders <Mono>BenchLook.jsx</Mono>: one screen frame, silent, no
        controls. It sends three sample orders through <Mono>createBench(data, {'{ now }'})</Mono> with the clock set back
        (a late dine-in till order with an allergy object, a note, held and fired courses, a dish with options
        taken off and added, a dish allergy and a seat, and its last fired dish voided when it has more than
        one; a GloriaFood order 9 minutes old with a promised time; a counter order with a meal deal or two
        dishes, made a rush, and order 1&apos;s first dish remade, Dropped) before the frame is put on the page.
        Messages: the bench posts <Mono>{'{ type: \'kds.ready\', venue, screens: [{ id, name, kds_design_id }], stations, notice }'}</Mono>{' '}
        (notice no_stations or no_dishes) to its parent; the designer answers{' '}
        <Mono>{'{ type: \'kds.look\', name, look, try: { screen_id } | { size, station_id }, view }'}</Mono> to the
        origin the ready came from, listening only to its own frame&apos;s window, and the bench only to its
        parent. Each message is <Mono>bench.setLook()</Mono> (the look stamp is part of the bench&apos;s config
        version) and a <Mono>pos.config</Mono> to the frame. The bench&apos;s link for its screens is one hook,{' '}
        <Mono>useBenchLink()</Mono>, shared with the test bench (one <Mono>request()</Mono>).
      </P>
      <P>
        <strong>Sizes and the order type badge</strong> (17 Dec 2026, no migration): the screen&apos;s text size
        (device <Mono>settings.text_size</Mono>) picks a row of <Mono>TEXT</Mono> in{' '}
        <Mono>pos/src/kitchen/KitchenApp.jsx</Mono>: <Mono>item</Mono> 15 / 18 / 22 px (dish names, and the
        order&apos;s allergy line <Mono>kds-allergy</Mono> and note <Mono>kds-note</Mono>), <Mono>mod</Mono>{' '}
        13 / 16 / 19 (options, parts, a dish&apos;s note and allergies, the top&apos;s second line{' '}
        <Mono>kds-head-line</Mono>, which wraps, and the small badges: parts ticked, VOID, ADD, REMAKE, the
        seat), <Mono>head</Mono> 15 / 17 / 20 (the title), <Mono>info</Mono> 11 / 13 / 16 (the Waiting / At /
        From / Then lines). The order type badge (<Mono>kds-type</Mono>) takes{' '}
        <Mono>orderTypeLook(types, typeId)</Mono> from kitchenColours.js: the type&apos;s own colour, else{' '}
        <Mono>ORDER_TYPE_COLOURS</Mono> by its place in the list (the third for a type not in it), with{' '}
        <Mono>inkOn()</Mono> words, so a light colour gets black words. The walkthrough on macaroonie.com
        (<Mono>api/platform-site/try-kitchen.js</Mono>) still keeps its own copy of the five colours. Test:{' '}
        <Mono>shared/pos/test/kitchenColours.test.mjs</Mono>.
      </P>
      <P>
        An order is <Mono>ready</Mono> (<Mono>orderFacts()</Mono>) when every dish has reached every board
        and runner on its way, and dishes with neither are done everywhere; it becomes{' '}
        <Mono>collected</Mono> by itself when everything is done and every dish's way ends at a runner
        (the runner handed it over), else when Collected is tapped. <Mono>boardState()</Mono> and{' '}
        <Mono>boardNumbers({'{ boardId, cfg }'})</Mono> give each board's own preparing / ready lists.{' '}
        <Mono>flowProblems()</Mono> (blocks saving: links to missing stations, out of a board, to itself,
        twice, unknown filters, circles) and <Mono>flowWarnings()</Mono> (nothing comes in, stations on no
        dish's way) are shared by the API and the designer.
      </P>
      <DataTable
        head={['Event', 'Payload', 'From']}
        rows={[
          ['kitchen.item_done', '{ order_id, station_id, item_id, done }', 'screen (a prep station: the dish goes on; the last one done bumps the ticket)'],
          ['kitchen.item_checked', '{ order_id, station_id, item_id, checked }', 'screen at an expo or runner: the packing check (ticks a dish off; nothing moves unless the station bumps when every dish is ticked)'],
          ['kitchen.bumped / kitchen.recalled', '{ order_id, station_id }', 'screen (the dishes go on to the next station; an expo / runner bump can make the order ready; recall undoes the last bump unless a later station has done its dishes)'],
          ['kitchen.remake', '{ order_id, station_id, item_id, reason? }', 'screen (item active again, logged)'],
          ['kitchen.priority', '{ order_id, on }', 'screen (rush)'],
          ['kitchen.collected', '{ order_id }', 'screen (pass, after ready)'],
          ['kitchen.order_in', '{ order }', 'server only: an online order (refused from devices)'],
          ['kitchen.flow_switched', '{ flow_id, by? }', 'a kitchen screen allowed to switch (by never sent), or the server (Store tech, by = the person): another flow in use from the next event (decideFlowSwitch(); refused permission, flow, stale, flow_empty); changes no order. Not in KITCHEN_DEVICE_EVENTS, so never from the live view'],
          ['kitchen.order_status', '{ order_id, status: ready | collected | cancelled }', 'server only: the online order changed on the orders board'],
        ]}
      />
      <P>
        Kitchen events need no staff member, don't open a trading day, and are refused with code{' '}
        <Mono>kitchen_off</Mono> at a venue with no stations. Refusals stay out of Till reports' Refused
        changes. The sequencer's store gains <Mono>loadKitchenOrders()</Mono>,{' '}
        <Mono>saveKitchenOrders()</Mono> and <Mono>saveKitchenLog()</Mono> (Postgres in{' '}
        <Mono>services/posSvc.js</Mono>; the in-memory test store and the future SQLite one do the same).
      </P>
      <DataTable
        head={['Table', 'What it holds']}
        rows={[
          ['kds_stations', 'Per venue: name, kind prep | expo | runner | board | balance (183, a Splitter) | printer (191) | sleeper (200), colour, settings jsonb { target_mins, late_mins, show_held, show_upcoming, summary_groups: [{ id, name, members: [{ kind dish | option, id | label, qty }] }], pieces (a Splitter: members, same shape), split_above (a Splitter: null = each ticket on one station, N = share a ticket with more than N pieces), share_mode (a Splitter: pieces | speed), rush_type_id / rush_count / rush_station_id (a Splitter\'s busy order type rule), printer_id (a printer box), delay_mins (a Sleeper, 1-240: its wait, or Finish together\'s most), hold_mode (a Sleeper, 323: fixed | together), extra_mins (a prep station, 323: 0-60 added to every dish\'s prep time), bump_when_checked (an expo or runner: the last dish ticked off bumps the ticket) }, sort_order, is_active.'],
          ['kds_balance_turns', 'Each Splitter\'s last pick (183): station_id (the box, PK, ON DELETE CASCADE), last_station_id, updated_at. Written by the sequencer (saveBalanceTurns()) so a tie goes to the next station. Forced RLS.'],
          ['kds_flows', 'A venue\'s kitchen flows (177): name (1-40, unique per venue ignoring case and spaces), layout jsonb { [stationId | start]: { x, y } } (where the designer draws each box), sort_order (the kitchen screen\'s list), off_station_ids uuid[] (182: the venue\'s stations this flow leaves out), timers jsonb (265: [{ id, name, from (\'start\' or a station / box id), from_when reached | done, to (a prep, expo or runner station / box), per dish | ticket, target_mins 1-240 }], at most 20, tidied by normaliseTimers() and checked by timerProblems() in shared/pos/kitchenTimers.js; read only by the kitchen report, never by the sequencer, screens or hub). Forced RLS like every tenant table. The migration made one "Main flow" per venue with stations or links, holding its links and layout, in use. A venue without any flow gets it from GET .../setup (ensureFlows()). Shared flows (192): venue_id NULL, boxes jsonb [{ id, name, kind }], box_links jsonb [{ id, from, to, targets }] (layout keys are box ids), names unique per tenant (index kds_flows_shared_name); a venue\'s own flow can\'t take a shared flow\'s name, a shared one can\'t take any flow\'s.'],
          ['kds_flow_edges', 'A flow\'s links (169, flow_id NOT NULL since 177, ON DELETE CASCADE with the flow): from_station_id (NULL = Orders in), to_station_id (both ON DELETE CASCADE), targets jsonb, exclude boolean (204: All except these, the link takes every dish its targets don\'t name; kept false when targets is empty), sort_order. One link per pair per flow (unique index on flow_id, from, to). Read them by flow_id, never by venue alone. Replaced kds_routes: each station\'s routes became one link from Orders in, every prep station got a link to every expo.'],
          ['kds_orders', 'Projection (like pos_checks): id text (a check id, web-<orders.id> or gf-<gloriafood_orders.id>), source till | online | gloriafood (178; taken from the id prefix by applyKitchenEvent(), never from the payload), check_id / order_id, status active | ready | collected | cancelled, state jsonb (the whole kitchen order), last_seq, dish_times_v (322: the version of the dish times rule its kds_dish_times rows were written with; 0 = not yet, filled by the backfill).'],
          ['kds_dish_times', 'Kitchen dish times (322): one row per dish per station it was done at (prep, expo, runner) or printed at (printer), written only from dishTimes() (shared/pos/kitchenTimes.js) by saveDishTimes() / keepDishTimes(). kitchen_order_id (FK kds_orders, CASCADE), order_number, order_source, order_type_id, revenue_stream_id, item_key (the check line or online item id), part_index (a meal deal part at a station that makes only some parts; no upper bound) with meal_item_id / meal_name, item_id, item_name, qty, section_id, station_id (FK kds_stations, SET NULL) with station_name / station_kind as they were, trading_day and hour (venue clock, of reaching the station; the day by pos_settings.day_starts_at), fired_at, reached_at, done_at, seconds_at_station, asleep_seconds, how (tapped | alone | with_ticket | later_station | order_ready | printed), prints, remade, recalled (a meal deal\'s on its first part\'s row at a station), voided / voided_at. Indexes: (kitchen_order_id), (station_id) (the foreign keys\' own deletes), (tenant_id, venue_id, trading_day), kds_dish_times_own (tenant_id, venue_id, station_id, item_id, trading_day) INCLUDE (seconds_at_station) WHERE how IN (tapped, alone) AND NOT voided. Forced RLS.'],
          ['kds_prep_times', 'Prep times (323): one row per venue, station (FK kds_stations, CASCADE) and dish (item_id, a menu_items id with no FK, as in kds_dish_times), unique (station_id, item_id). learned_secs / learned_n / learned_at (the median of the dish\'s own times there over 28 trading days and how many, learnPrepTimes()), set_secs (0-14400, typed by a person) / set_by / set_at. Used = usedPrepSecs(). Read by loadKitchenConfig() (prep_times), kitchenTestData() and prepTimesView(); a report decision of settings. Forced RLS.'],
          ['kds_log', 'One row per bump and remake: station (id, name, kind), seconds since the dishes arrived or were fired, items, order source / type / number, reason, recalled_at (a recalled bump is left out of the report). Feeds the Kitchen report and its CSV.'],
          ['pos_devices', 'kind kds; settings { station_ids, view tickets | on_order, columns, text_size, sound, can_switch_flow (absent = true: its flow button may put another flow in use), ticket_main auto | number | tent | table | name (the ticket header\'s title: ticketTitle() in pos/src/kitchen/KitchenApp.jsx; auto or absent = table, tab or guest name with the order number beside it; another field falls back to auto when the order lacks it), kds_design_id (migration 355: the screen\'s own design, null or absent = the group\'s default; checkKdsDesign()) }.'],
          ['pos_settings', 'kds_online_orders (send accepted online orders), kds_online_ready (ready in the kitchen marks the online order ready, collected completes it; for GloriaFood orders: their board status), kds_gloriafood (178, default off: send GloriaFood orders), kds_gloriafood_types jsonb ({ pickup | delivery | dine_in | order_ahead | table_reservation: order type id | null }; a key left out is matched by name by gloriaFoodTypes()), kds_gloriafood_lead_mins (0-240, default 20: an order for later comes on this long before its time), kds_active_flow_id (the flow in use, ON DELETE SET NULL; NULL = the first), kds_flow_switched_at / kds_flow_switched_by (the last switch: a screen\'s name or a person\'s email). kds_flow_layout moved to kds_flows.layout (177).'],
        ]}
      />
      <H3>Kitchen dish times (migration 322)</H3>
      <P>
        How long each dish took at each station, as rows (<Mono>kds_dish_times</Mono>) the report builder and,
        next, learned prep times read; the times used to sit only inside <Mono>kds_orders.state</Mono>. The one
        rule is <Mono>dishTimes(order, cfg, now, {'{ timeZone, dayStartsAt }'})</Mono> in{' '}
        <Mono>shared/pos/kitchenTimes.js</Mono>: for each fired dish and each station of its way in{' '}
        <Mono>cfg.stations</Mono> of a bump kind with <Mono>item.done[station]</Mono> set, a row with{' '}
        <Mono>reached_at</Mono> (<Mono>flowTimes().arrived(station)</Mono> when the dish was done there),{' '}
        <Mono>done_at = item.done[station]</Mono>, the seconds between, and <Mono>asleep_seconds</Mono> (what the
        Sleepers before it held it for: <Mono>sleptBefore()</Mono> in <Mono>kitchen.js</Mono>); for a printer
        station with <Mono>item.printed[station]</Mono>, the first print of the ways that printed
        (<Mono>printed_via</Mono>) with <Mono>prints</Mono> = how many, reached when the dish came along those ways
        (a way started again after it printed, a remake from the pass, takes the print&apos;s time). A meal deal is
        one row at a station that gets all its parts (the pass and runners always), else a row per part made there;
        its <Mono>remade</Mono> and <Mono>recalled</Mono> sit on its first part&apos;s row. <Mono>trading_day</Mono>{' '}
        and <Mono>hour</Mono> are both of <Mono>reached_at</Mono> (an order taken last night for today counts
        today). <Mono>now</Mono> is never earlier than <Mono>o.updated_at</Mono>. Merged orders and dishes not
        fired give none; a station no longer in the config gives none.
      </P>
      <P>
        <strong>Kept when the dish is done</strong>: every write of <Mono>item.done</Mono> in{' '}
        <Mono>shared/pos/kitchen.js</Mono> (<Mono>finish()</Mono>, <Mono>finishBefore()</Mono>, the order
        status&apos;s finishAll) goes through <Mono>timeDone()</Mono>, which keeps{' '}
        <Mono>{'item.timed[station] = { at, how, reached, asleep }'}</Mono> for a bump station at that moment;{' '}
        <Mono>notDone()</Mono> takes it back with the done time (undo, recall, remake). <Mono>how</Mono>:{' '}
        <Mono>tapped</Mono> (<Mono>kitchen.item_done</Mono> at the station, or the tick that bumped the pass with
        bump when checked), <Mono>alone</Mono> / <Mono>with_ticket</Mono> (a bump of one dish there / of several),{' '}
        <Mono>later_station</Mono> (a later station forced it through: a pass bump, tick or tap of a dish still
        upcoming) and <Mono>order_ready</Mono> (<Mono>kitchen.order_status</Mono> ready or collected). So nothing
        after it changes the row: a Sleeper&apos;s delay changed, the dish moved or merged onto another check (the
        record goes with the item; its bump stays behind), a pass&apos;s tick taken back, the rest of the ticket
        finished another way, an older bump before a remake. <Mono>dishTimes()</Mono> uses the record when its{' '}
        <Mono>at</Mono> is the dish&apos;s done time now. A dish done before it was kept (orders kept before{' '}
        <Mono>DISH_TIMES_V</Mono> 2) is read from a bump not brought back at exactly its done time (another
        station&apos;s: <Mono>later_station</Mono>; one dish there: <Mono>alone</Mono>; more: <Mono>with_ticket</Mono>),
        else the order&apos;s <Mono>ready_at</Mono> / <Mono>collected_at</Mono> (<Mono>order_ready</Mono>), else{' '}
        <Mono>with_ticket</Mono>, never an own time; its arrival is worked out with today&apos;s config, and an
        arrival after its done time gives no row. Several parts of one meal made at a station are{' '}
        <Mono>with_ticket</Mono>. <Mono>OWN_TIME_HOWS</Mono> (tapped, alone) are the dish&apos;s own time;{' '}
        <Mono>ELSEWHERE_HOWS</Mono> (later_station, order_ready) aren&apos;t time the station took.{' '}
        <Mono>remade</Mono> = <Mono>item.remade[station]</Mono> (kept by <Mono>kitchen.remake</Mono> since 322;
        before it, 1 where <Mono>item.reset</Mono> names the station); <Mono>recalled</Mono> = bumps brought back
        holding the pair; voided dishes keep their rows, flagged.
      </P>
      <P>
        <strong>Writes</strong>: the Postgres store&apos;s <Mono>saveKitchenOrders()</Mono> (<Mono>services/posSvc.js</Mono>)
        upserts the orders with <Mono>dish_times_v = DISH_TIMES_V</Mono>, then <Mono>keepDishTimes(tx, tenantId,
        venueId, orders, {'{ cfg, timeZone, dayStartsAt, at }'})</Mono> (<Mono>services/kitchenSvc.js</Mono>) runs{' '}
        <Mono>saveDishTimes()</Mono>, which deletes and inserts their rows, in a savepoint of the same transaction,
        with the kitchen config, time zone and day start the sequencer used for the event (the store&apos;s context)
        and the event&apos;s <Mono>received_at</Mono>. If it fails (a row the table refuses), it logs{' '}
        <Mono>[kitchen] dish times not written</Mono>, sets the orders&apos; <Mono>dish_times_v</Mono> to 0 for the
        next backfill and the event goes ahead: dish times never refuse a tap. Every kitchen
        change goes through it: till events, kitchen taps, online and GloriaFood orders, the printers&apos; minute sweep,
        and events a venue hub decided first (they reach the cloud&apos;s sequencer through{' '}
        <Mono>POST /pos-api/hub/events</Mono>; the hub&apos;s own store keeps no such table). <strong>Backfill</strong>:{' '}
        <Mono>backfillDishTimes()</Mono> (system mode, a venue at a time under <Mono>pos:&lt;venue&gt;</Mono>, 200
        orders a transaction, try-lock <Mono>kds:dish-times</Mono>) fills orders with <Mono>dish_times_v</Mono> below{' '}
        <Mono>DISH_TIMES_V</Mono> from today&apos;s kitchen config (a venue whose orders an event saved while it
        waited for the lock is passed over, not the end of the run), run by the background job{' '}
        <Mono>kitchen-dish-times</Mono> (<Mono>api/src/jobs/</Mono>, every: null) once per API start: the deploy
        needs no manual step. Raising <Mono>DISH_TIMES_V</Mono> rewrites every order.
      </P>
      <P>
        <strong>Reports</strong>: subject <Mono>kitchen.dish_times</Mono> (<Mono>catalogue/kitchen.js</Mono>,
        pos_reports; dated by <Mono>trading_day</Mono>; links station, kitchen order, menu dish, meal, section,
        order type, stream; figures leave out voided rows, and the times, Lines timed and On time leave out{' '}
        <Mono>ELSEWHERE_HOWS</Mono>, counted as Finished elsewhere; Lines timed counts rows, Kitchen tickets&apos;
        Dishes quantities; the synonyms prep time and cook time are on Median own time; Median time and Median own time use the catalogue&apos;s{' '}
        <Mono>median()</Mono> measure, <Mono>percentile_cont(0.5)</Mono>, which can&apos;t be read through a list of rows)
        and the starter <Mono>kitchen_dish_times</Mono> (Dish times by station). Learned prep times read{' '}
        <Mono>{"percentile_cont(0.5) WITHIN GROUP (ORDER BY seconds_at_station) ... WHERE tenant_id = $1 AND venue_id = $2 AND trading_day >= $3 AND how IN ('tapped', 'alone') AND NOT voided GROUP BY station_id, item_id"}</Mono>,
        served by <Mono>kds_dish_times_own</Mono>.
      </P>
      <H3>API</H3>
      <DataTable
        head={['Route', 'What it does']}
        rows={[
          ['GET /pos-api/config (kds device)', 'kdsConfig(): stations (active only, boards too), flow (the links of the flow in use, a shared one resolved at the venue), flows [{ id, name, shared, station_ids (the stations its links send dishes to, in station order), ready (whether a screen may put it in use: flowReadyForScreens(), the rule decideFlowSwitch() refuses flow_empty by, over the same links and whether the venue has a kitchen; false shows Not ready) }], active_flow_id, flow_switched_at / flow_switched_by, the device\'s settings, courses, venue name and time zone, looks { [design id]: { id, name, look } } and look_default (the group\'s screen designs, migration 355). No staff, PINs or menus. version changes with any of them (a switch too); the flow in use here is only the starting value: the screen follows its kitchen sync\'s flow.'],
          ['PUT /pos-api/kitchen/flow', '{ flow_id } the same switch as kitchen.flow_switched from this kds device, answered at once: switchFlow() with the screen as the device; returns { flow_id, name, switched_at, switched_by, changed } (changed false: already in use). 403 for any other device kind or a screen with can_switch_flow false (read fresh from pos_devices), 404 for a flow not at its venue. The kitchen screen itself sends the event (offline too).'],
          ['GET /pos-api/kitchen/sync?since=', 'Kitchen orders changed since a seq (reset with every live order when far behind), flow (the flow in use: { id, switched_at, switched_by }, flowInUseNow()) and server_time for the screen\'s clock. The venue hub answers the same with its view\'s flow.'],
          ['POST /pos-api/events', 'Takes kitchen events from kds devices (server-only types refused), kitchen.flow_switched among them. The answer has kitchen (orders touched). Broadcasts pos.seq with kinds [checks | kitchen] (tills skip kitchen-only changes; a switch counts as kitchen) and kitchen.board to screens:<venue>.'],
          ['/api/pos/venues/:id/kds-stations, /kds-stations/:id, .../kds-stations/order', 'Stations (pos_setup manage). Turning a station into a board drops its links onward and takes it off kitchen screens; a kitchen screen can\'t show a board (422).'],
          ['PUT /api/pos/kds-flows/:id', '{ links: [{ from, to, targets, exclude }], layout, off_station_ids, timers } replaces one flow\'s links, layout and the stations it leaves out (182; no list = none out; a link touching one is 422) (pos_setup manage). 422 with the first flowProblems() message (links name the flow\'s venue\'s stations); dish / section / revenue stream / order type ids must be the tenant\'s; layout keys that aren\'t start or a station are dropped. Returns { id, links, layout, off_station_ids, warnings }. Device filters name the venue\'s tills and kiosks. A shared flow takes { boxes, links, layout } instead (box ids are uuids, boxProblems() and flowProblems() on the boxes, links only between boxes, stream and device filters by name, menu ids checked) and returns { id, shared, boxes, links, layout, warnings }, warnings including each location that lacks a box\'s station or has one of another kind; it broadcasts pos.config to every venue. GET /api/pos/venues/:id/setup returns kds_flows (own then shared: [{ id, name, sort_order, layout, shared, off_station_ids, links, boxes? }]), kds_active_flow_id, kds_flow_switched_at / _by, kds_locations [{ id, name, active_flow_id, stations }] (every venue, for matching boxes) and kds_shared_names { revenue_stream, device } (every active name, once). Deleting a revenue centre takes it out of every filter of every own flow (a link left with no filter goes; an Except link left with none becomes a link for every dish); shared flows name streams, so nothing to drop. exclude without targets is saved as false; an Except link can\'t name every dish (default) and links out of a Splitter can\'t be Except (they take no filter).'],
          ['POST /api/pos/venues/:id/kds-flows', '{ name, copy_from?, shared? } a new flow at the end of its list: empty, or a copy of copy_from (one of this venue\'s flows or a shared one, else 404). shared true makes it shared (pinActiveFlows() first). Copies go either way: own to shared with shareFlow(); shared to own with resolveSharedFlow() (links whose stream / till filters all name nothing here are dropped, unmatched stations go to off_station_ids, the layout follows the matches). 422 when the name is taken.'],
          ['PATCH / DELETE /api/pos/kds-flows/:id', 'Rename ({ name }, 422 when taken); delete (422 for the flow in use: put another in use first; takes the till lock so it can\'t race a switch). A shared flow: 422 "in use at X" while any venue has it in use (after pinActiveFlows()); both broadcast to every venue.'],
          ['PUT /api/pos/kds-flows/shared/order', '{ ids } the shared flows\' order, the same at every location (pos_setup manage; pinActiveFlows() first).'],
          ['PUT /api/pos/venues/:id/kds-flows/order, .../kds-flows/active', 'order: { ids } sort order (keeps the flow in use in use, writing its id down if it was only "the first", under the venue\'s sequencer lock); active: { flow_id } switchFlow(): the event kitchen.flow_switched from the server with the person\'s email as by. Both pos_setup manage; order broadcasts pos.config, a switch pos.seq kinds kitchen.'],
          ['GET /api/pos/venues/:id/kitchen-report[.csv]?from=&to=', 'Per station: tickets, items, average, median, p90, max, on time (within target_mins), late; by hour; remakes. timers (265): every timer of the venue\'s flows (own then shared) as { flow_id, flow_name, flow_in_use, id, name, from_name, to_name, from_when, per, target_mins, missing, count, avg_secs, median_secs, p90_secs, max_secs, on_time, on_time_pct, slowest [{ number, item, seconds, at }] }, worked out by kitchenTimers() (kitchenSvc) over the kds_orders created in the period (at most 20,000: timers_capped); missing = a shared flow\'s box with no station of its name here. CSV: every bump and remake (pos_reports view).'],
          ['GET /api/pos/venues/:id/prep-times', 'prepTimesView() (pos_setup view; routes/kitchenPrep.js, the kitchen area\'s, in api/src/areas/kitchen.js): { stations, dishes, times [{ station_id, item_id, learned_secs, learned_n, learned_at, set_secs, set_by, set_at, used_secs }], reach, sleepers [{ id, name, hold_mode, delay_mins, dishes: [{ item_id, stations, missing, finish_secs, before }] }], flow_id, learn { days, min, at, own, timed } }.'],
          ['PUT /api/pos/venues/:id/prep-times', '{ times: [{ station_id, item_id, set_secs: 0-14400 | null }] } (1-500, a pair once; pos_setup manage): only those pairs change (null clears the time set). 422 for a station that isn\'t one of the venue\'s prep stations or a dish not on its menus. Returns the view. Counts for dishes fired after it (a held dish keeps its hold).'],
          ['POST /api/pos/venues/:id/prep-times/learn', 'learnPrepTimes() for the venue now (pos_setup manage); returns the view and learned (how many station and dish pairs had dishes of their own in the window; the card says it, or why there was nothing to learn from).'],
          ['POST /api/pos/venues/:id/kitchen-test', 'A signed link to the kitchen test bench (pos_setup view): { token, url } (8 hours). See The kitchen test bench below.'],
          ['GET /pos-api/kitchen-test?token=', 'The bench\'s data (kitchenTestData()): stations, courses, order types, flows with their links, kitchen screens, tables, revenue streams, the live menus\' dishes (no prices) and expires_at. 401 for a bad, run out or other-kind link; 404 when the link\'s venue isn\'t its tenant\'s. Reads only.'],
          ['POST /api/pos/venues/:id/kitchen-live', 'A signed link to the live kitchen view (pos_setup view): { token, url, expires_at, can_bump } (12 hours, kind kitchen_live). The link carries b: 1 and by (the maker\'s email) only when the maker has pos_setup manage (permissionLevel()): only then may the page bump. See The live kitchen view below.'],
          ['GET /pos-api/kitchen-live?token=', 'The live view\'s setup (kitchenLiveData()): the kitchen screen config without printers, the venue\'s kitchen screens not removed ({ id, name, short_code, settings, linked, last_seen_at }), its order ready boards (boards: { screens: orderBoardScreens(), stations: the board stations { id, name }, address: screensOrigin() }), can_bump (the link\'s b), expires_at and server_time. 401 (code link) for a bad, run out or other-kind link; 404 when the link\'s venue isn\'t its tenant\'s. Reads only.'],
          ['GET /screen-api/live/config?token=&screen=<id> | &board=<board station id | all>[&version=]', 'A live view board\'s config, by the same signed link (never a screen pairing): liveScreenConfig() (the venue\'s menu screen as screenConfig() gives it, no venue hub; 404 code gone for another venue\'s screen) or liveBoardConfig() (a plain 1920 x 1080 board, one Order status block of that board station\'s numbers or of every order; 404 for a station that isn\'t the venue\'s active board). Exactly one of screen / board (400). { unchanged, version } when the version matches. 401 code link as above. Rate limit 240 a minute.'],
          ['GET /screen-api/live/orders?token=', 'boardFor() for the link\'s venue, as GET /screen-api/orders gives a screen. Same 401.'],
          ['GET /pos-api/kitchen-live/sync?token=&since=', 'The venue\'s kitchen orders as GET /pos-api/kitchen/sync gives a kitchen screen (kitchenSync(): reset from 0 or a sequence the server doesn\'t know, then what changed), plus source: cloud. Same 401 / 404. Reads only.'],
          ['POST /pos-api/kitchen-live/events?token=', '{ screen_id, events } the live view\'s taps while its Allow bumping switch is on (5 Nov 2026). 403 code view_only for a link that can only watch (no b); 404 when screen_id is neither a kitchen screen of the link\'s venue (pos_devices kind kds, not removed) nor an active bumping station of it (One per station). Only KITCHEN_DEVICE_EVENTS (item_done, item_checked, bumped, recalled, remake, priority, collected); any other type is refused on its own (code view_only). The rest go through takeEvents() as device live:<screen id> (kind kds, the link\'s tenant and venue) with actor "Live kitchen view (<email>)", so deviceEvent(), the sequencer, the broadcasts and afterKitchen() (online orders\' and GloriaFood\'s board status) run as for a kitchen screen. Same 401. Rate limit 240 a minute; at most MAX_BATCH events.'],
          ['GET /screen-api/orders', 'boardFor(): { preparing, ready } for every counter and online order, and boards: { [board station name, lower case]: { preparing, ready } } per order ready board, for the Order status block (opts.board picks one by name; screens with one get needs_orders in their config, poll every 15 s and refetch on kitchen.board).'],
        ]}
      />
      <H3>Online orders</H3>
      <P>
        <Mono>orderSvc.js</Mono> calls <Mono>kitchenOnOnlineOrder()</Mono> (<Mono>services/kitchenSvc.js</Mono>)
        after an order is placed or changes status. Accepted (or auto-accepted) orders go in through{' '}
        <Mono>submitServerEvent('kitchen.order_in')</Mono> with <Mono>onlineSnapshot()</Mono> (items routed
        like till dishes; <Mono>fire_at</Mono> = collection time minus the ordering lead time for later
        orders); ready / completed / rejected / cancelled on the orders board follow as{' '}
        <Mono>kitchen.order_status</Mono>. The other way, a pass bump or collect calls{' '}
        <Mono>changeStatus()</Mono> (actor "Kitchen screen &lt;name&gt;") when{' '}
        <Mono>kds_online_ready</Mono> is on, so the guest gets the ready email:{' '}
        <Mono>afterKitchen()</Mono> in <Mono>posApi.js</Mono> takes <Mono>onlineMoves()</Mono> and hands
        them to <Mono>applyOnlineMoves(tenantId, venueId, moves, {'{ actor, log }'})</Mono>, which moves an
        order only while it isn&apos;t past the move (ready from accepted or preparing, completed from
        ready; GloriaFood&apos;s board status the same way), so it is safe to run again.
      </P>
      <H3>Catch-up after a killed worker (19 Dec 2026)</H3>
      <P>
        Both directions run after the commit, once the answer may already have gone: a worker killed in
        between (a memory restart, a deploy) leaves them undone, and nothing sends the request again (a
        payment webhook that comes again finds the payment succeeded and stops; a kitchen bump sent again is
        a duplicate, which <Mono>onlineMoves()</Mono> skips). The <Mono>online-catch-up</Mono> job
        (<Mono>jobs/online-catch-up.js</Mono>, every minute) runs <Mono>catchUpOnlineOrders()</Mono>{' '}
        (<Mono>services/orderSvc.js</Mono>): one query in system mode over online orders placed to ready
        and placed within <Mono>STALE_HOURS</Mono>, joined to their ticket (<Mono>kds_orders.id</Mono>{' '}
        <Mono>'web-' || orders.id</Mono>), the venue&apos;s kitchen stations and{' '}
        <Mono>pos_settings</Mono>, and <Mono>email_log</Mono>; <Mono>catchUpSteps(row)</Mono> (pure)
        decides per order. Each step only between <Mono>CATCH_UP_GRACE_SECS</Mono> (30: the live step has
        had its chance) and <Mono>CATCH_UP_MINS</Mono> (15) after its own time: an accepted or preparing
        order with no ticket at a venue whose kitchen takes online orders goes in by{' '}
        <Mono>kitchenOnOnlineOrder()</Mono> (from <Mono>accepted_at</Mono>); a ticket the kitchen made
        ready (<Mono>kds_orders.ready_at</Mono>) or handed over (<Mono>collected_at</Mono>) while the order
        is behind it moves on by <Mono>applyOnlineMoves()</Mono> with actor{' '}
        <Mono>CATCH_UP_ACTOR</Mono> &quot;Kitchen screen (caught up)&quot;, when{' '}
        <Mono>kds_online_ready</Mono> is on; the guest&apos;s emails are the ordering side&apos;s (see
        Web ordering). One ticket per order: <Mono>kds_orders.id</Mono> is the primary key and{' '}
        <Mono>kitchen.order_in</Mono> refuses an order the kitchen has, and{' '}
        <Mono>kitchenOnOnlineOrder()</Mono> returns whether an event went in. It plans from the order&apos;s
        status read again inside its own transaction, not the copy it was given (the catch-up&apos;s row can be
        a minute old: an order cancelled since is never sent in), and after a <Mono>kitchen.order_in</Mono>{' '}
        that went in it reads the order once more and copies a status that changed meanwhile
        (<Mono>follow</Mono>), so a cancel that ran while the ticket was being made, and found no ticket to
        cancel, still reaches the kitchen screens. Migration 366 adds the
        indexes it reads by (<Mono>orders_in_kitchen_idx</Mono>, <Mono>email_log_order_idx</Mono>). Not
        caught up: the kitchen following the board (ready, completed, cancelled copied to the ticket),
        GloriaFood orders. Tests: <Mono>api/test/kitchen-online-catch-up.test.mjs</Mono>.
      </P>
      <H3>GloriaFood orders (migration 178)</H3>
      <P>
        <Mono>kitchenOnGloriaFood(tenantId, venueId, ids)</Mono> (<Mono>services/kitchenSvc.js</Mono>) runs
        after <Mono>gloriafood_orders</Mono> rows are stored or updated (<Mono>ingestWithTx()</Mono> returns
        their <Mono>ids</Mono>; <Mono>ingestOrders()</Mono> and <Mono>pollVenue()</Mono> call it once the
        transaction has committed, not awaited, since GloriaFood wants its answer within 15 s) and after{' '}
        <Mono>POST /api/orders/gloriafood/:id/status</Mono>. It holds an advisory lock per venue
        (<Mono>gf-kitchen:&lt;venue&gt;</Mono>) while it reads the rows and submits, so an order and its
        cancellation pushed together land in that order; the rows are read fresh by id, never taken from
        the push. For a row not yet in the kitchen: only when <Mono>kds_gloriafood</Mono> is on, the
        status is accepted, the board status isn&apos;t ready / completed, the order isn&apos;t imported
        (<Mono>received_via = 'import'</Mono>) and its fulfil (or accepted) time is less than two hours
        past, <Mono>kitchen.order_in</Mono> with <Mono>gloriaFoodSnapshot()</Mono>: id{' '}
        <Mono>gf-&lt;uuid&gt;</Mono>, number = GloriaFood&apos;s order id, guest first name, table number,
        type from <Mono>gloriaFoodTypes()</Mono> (type_name = our type&apos;s name, else GloriaFood&apos;s
        label), note = instructions (test orders, <Mono>source = 'admin'</Mono>, get &quot;GloriaFood test
        order&quot;), <Mono>fire_at</Mono> = fulfil time minus <Mono>kds_gloriafood_lead_mins</Mono> for{' '}
        <Mono>for_later</Mono> orders. Dishes keep GloriaFood&apos;s options (&quot;2 x Extra egg&quot;)
        and are matched by name to the venue&apos;s live menus (<Mono>dishMatcher()</Mono>: lower case,
        spaces collapsed, first match wins), which gives them <Mono>item_id</Mono> / <Mono>section_id</Mono>{' '}
        for the flow&apos;s dish and section links and the menu&apos;s name (kitchen name if set); no match
        routes by order type and default links. For a row already in the kitchen:{' '}
        <Mono>kitchen.order_status</Mono> cancelled (status canceled in GloriaFood), ready (board ready) or
        collected (board completed). The other way, <Mono>onlineMoves()</Mono> returns GloriaFood moves too
        and <Mono>applyOnlineMoves()</Mono> (from <Mono>afterKitchen()</Mono> in <Mono>posApi.js</Mono>) sets <Mono>board_status</Mono> ready (from
        accepted / preparing) or completed, <Mono>board_status_by</Mono> &quot;Kitchen screen &lt;name&gt;&quot;,
        and broadcasts <Mono>order.updated</Mono> (source gloriafood) when <Mono>kds_online_ready</Mono> is
        on. GloriaFood itself is never told. A change to an order&apos;s dishes after it reached the kitchen
        isn&apos;t copied. Store tech: <Mono>GET .../setup</Mono> returns <Mono>gloriafood</Mono>{' '}
        (<Mono>{'{ show_on_board, types }'}</Mono>, null without a link); the PATCH checks type ids are the
        tenant&apos;s (422). Tests: <Mono>api/test/gloriafood-kitchen.test.mjs</Mono>.
      </P>
      <H3>The screen</H3>
      <P>
        <Mono>pos/src/kitchen/store.js</Mono> keeps confirmed kitchen orders (last sync), an IndexedDB
        outbox of this screen's taps, and shows confirmed + outbox applied with{' '}
        <Mono>applyKitchenEvent()</Mono>, like the till's store. It syncs over the socket and a poll,
        keeps a clock offset from <Mono>server_time</Mono> for the timers, and goes through{' '}
        <Mono>lib/transport.js</Mono> (hub first when one is set). <Mono>kitchenCfg()</Mono> /{' '}
        <Mono>useCfg()</Mono> give the shared rules the stations and flow. <Mono>KitchenApp.jsx</Mono>:
        tickets in columns (<Mono>stationTickets(orders, station, now, cfg)</Mono>: each item with state,
        where (stations it is at now), from, next, and per ticket elsewhere = dishes going through another
        expo or runner), BUMP / READY (expo) / DONE (runner), the Ready panel at expos and runners
        (<Mono>readyOrders()</Mono>), the On order counts
        (<Mono>onOrderCounts()</Mono>), speed figures (<Mono>stationStats()</Mono>), Prev / bring back
        (<Mono>recentBumps()</Mono>), orders for later (<Mono>laterOrders()</Mono>), bump bar keys, wake
        lock and full screen. The flow notices come from <Mono>flowNoticeStep(seen, prev, next, {'{ names, from, to }'})</Mono>{' '}
        (<Mono>shared/pos/kitchen.js</Mono>, every kitchen sync): a move back to a flow seen before means a
        switch wasn&apos;t kept only through one source (the venue hub&apos;s view taking back a switch the
        cloud refused), so the states seen are dropped when the screen moves between the hub and the cloud,
        and the hub answering again, or the cloud taking the hub&apos;s switch, says who switched. The first
        sync after the screen starts compares with the flow it knew when it was turned off
        (<Mono>flowBeforeSync()</Mono>: <Mono>startFlow</Mono> in <Mono>store.js</Mono>, the saved sync&apos;s
        flow, else the saved config&apos;s <Mono>active_flow_id</Mono>, read before the config loads again),
        so a screen turned on after a switch says the flow changed and who changed it; a screen that started
        knowing no flow (just linked, the bench, the live view) says nothing. Not ready in
        the flow panel is the config&apos;s <Mono>flows[].ready</Mono>, and the store refuses a switch to a flow
        that isn&apos;t ready at once (<Mono>flowEmptyText()</Mono>, the sequencer&apos;s words).
      </P>
      <InfoBox type="info">
        Offline between the till and the kitchen needs the venue hub: a web app can't accept connections
        or find other devices on the LAN, so two tablets can't talk to each other without a server they
        both reach. With the hub, tills and kitchen screens point at it (<Mono>hub_url</Mono>) and it runs
        the same sequencer and kitchen rules. Admin: <Mono>components/pos/KitchenSection.jsx</Mono> (Store
        tech → Kitchen screens, a tab a part, <Mono>?part=</Mono> screens, stations, prep, designs or online:{' '}
        <Mono>ScreensTab</Mono>, <Mono>StationsTab</Mono>, <Mono>OnlineTab</Mono>),{' '}
        <Mono>KitchenStation.jsx</Mono> (<Mono>StationModal</Mono>, a station&apos;s window, also opened from the
        flow designer), <Mono>kitchenWords.js</Mono> (their words, no React),{' '}
        <Mono>components/pos/KitchenFlow.jsx</Mono> and <Mono>KitchenFlowPanels.jsx</Mono> (the flow designer, on its own page since migration
        241: Store tech → Kitchen flow designer, <Mono>/pos/kitchen-flow</Mono>,{' '}
        <Mono>KitchenFlowSection</Mono>), Kitchen tab in{' '}
        <Mono>pages/PosReports.jsx</Mono>, Order status block in <Mono>shared/screenLayout.js</Mono> +{' '}
        <Mono>ScreenDesigner.jsx</Mono>.
      </InfoBox>
      <H3>Flow designer</H3>
      <P>
        <Mono>KitchenFlow.jsx</Mono>: a scrolling canvas of boxes (<Mono>[data-node]</Mono>, Orders in +
        every station, each saying what it does: <Mono>boxWords()</Mono>) and links (SVG curves with their words on
        them, <Mono>linkLabel()</Mono>, put clear of the boxes by <Mono>placeLabels()</Mono>). Drag a
        box (pointer events with capture; the canvas scrolls when dragging near its edge),
        drag its dot onto another box (<Mono>elementFromPoint</Mono> on release), or link by tapping: the dot then the
        next box, or Pick where to / Pick where from in a box&apos;s panel (<Mono>whyNot()</Mono> says why two boxes
        can&apos;t be linked). Add a box (<Mono>AddPanel</Mono>) puts back a station left out, adds a box to a shared
        flow, or opens <Mono>StationModal</Mono> for a new station, by a tap or by a drag onto the canvas
        (<Mono>placeAt()</Mono>; <Mono>waiting</Mono> remembers where a new station was dropped until it is saved and
        comes back in the setup). The panel edits a link&apos;s filter (the tenant&apos;s order types, revenue streams, a section / dish search)
        and its Every dish / Only some / All but some choice (<Mono>exclude</Mono>, <Mono>data-except</Mono>), shows a box&apos;s links, or <Mono>Check a dish</Mono> (<Mono>itemRoute()</Mono> on the draft, its
        links and boxes highlighted). Above the canvas <Mono>flowSentence()</Mono> says the flow in a sentence and
        under it <Mono>flowSteps()</Mono> box by box; <Mono>goesWords()</Mono> says links in the order{' '}
        <Mono>linkRank()</Mono> takes them. <Mono>placeMissing()</Mono> gives boxes without a saved place their{' '}
        <Mono>tidyLayout()</Mono> place (columns by the longest way from Orders in, else by kind) so boxes
        never jump; a flow with no saved layout re-tidies as links change until a box is moved by hand.
        Explicit Save / Discard, Undo and Redo (<Mono>useUndo()</Mono> in{' '}
        <Mono>components/layout/designer.jsx</Mono>), problems block Save, Full screen (Escape leaves). What changes
        while a save runs stays, still to be saved; leaving, or opening another flow, with changes asks. View only: no
        grips, dots or Save; links and boxes still open their panels.
      </P>
      <H3>A station switched off (1 Jan 2027, no migration)</H3>
      <P>
        <Mono>kds_stations.is_active</Mono> false (In use off): a dish sent from then on skips the station.{' '}
        <Mono>nextStations()</Mono> in <Mono>shared/pos/kitchen.js</Mono> follows the link that takes the dish as ever; when
        it leads to a station in <Mono>cfg.off</Mono> (<Mono>{'{ [id]: kind }'}</Mono>, <Mono>offStations()</Mono>) the dish
        goes on to where that station would send it, as if it came straight from the one before. Only towards someone: when no
        prep station, expo or runner comes after it for that dish (nothing, or an order ready board) the link counts as not
        there, and the next closest one takes the dish; a way that only prints is taken when no other link takes the dish.
        The same holds for a Sleeper, Setter or Splitter in use whose way on is closed. A Splitter shares between its
        stations in use; switched off, or with none of them in use, it is passed by its first station on the Stations list,
        never by all. The way is decided when the dish is sent (<Mono>item.route</Mono> has only stations in use), so
        switching the station on again changes nothing for a dish sent while it was off. A course held when a Splitter or
        its stations are switched off is decided the same way when it is fired (<Mono>balanceTicket()</Mono>).
        A dish keeps the prep stations nobody made it at because they were closed (<Mono>item.skips</Mono>, a meal
        deal&apos;s on its parts: <Mono>{'[{ id, name, from }]'}</Mono>): those it passes as it is sent, and when no prep
        station is on its way, those it would have gone to; settled when its Splitters are; and one closed since, as soon
        as a later station works on the dish (<Mono>keepSkips()</Mono>). <Mono>skippedBy()</Mono> reads them with the ones
        on its way closed now (the config&apos;s <Mono>off</Mono> and <Mono>off_names</Mono>). Made there means{' '}
        <Mono>item.timed</Mono> or the part&apos;s tick, never <Mono>item.done</Mono> alone: the pass writes that past a
        closed station. <Mono>stationTickets()</Mono> gives <Mono>skipped</Mono> and <Mono>unmade</Mono> (made at no
        prep station: not PREPARED, <Mono>ticketLook()</Mono>), and <Mono>skipWords()</Mono> (<Mono>flowWords.js</Mono>)
        is the mark on the screen and the printed line: Grill is off, or Grill was off. <Mono>flowsWithLinks()</Mono> keeps the links through
        a station switched off while it leads on to one in use (<Mono>linksInUse()</Mono>), for the sequencer, the venue
        hub, the kitchen screens&apos; Not ready and the test kitchen. A hub with older code doesn&apos;t know <Mono>off</Mono>: dishes stop before the station, as they
        did, until it updates itself. Check a dish draws the stations passed (<Mono>cfg.show_off</Mono>).
      </P>
      <H3>Pepper and the flow (1 Jan 2027, no migration)</H3>
      <P>
        <Mono>api/src/ai/tools/kitchen.js</Mono>, module Store tech (<Mono>pos_setup</Mono>):{' '}
        <Mono>kitchen_flows</Mono> reads; <Mono>switch_kitchen_flow</Mono>, <Mono>make_kitchen_flow</Mono> and{' '}
        <Mono>change_kitchen_flow</Mono> are confirmed and can be undone; <Mono>delete_kitchen_flow</Mono> is destructive.
        All go through the routes the designer uses. A card says which dishes change their way:{' '}
        <Mono>flowChanges()</Mono> in <Mono>shared/pos/flowChange.js</Mono> runs <Mono>dishRoute()</Mono> over the flow
        before and after for every dish, one typed in by hand and what is typed in for a meal deal, for each kind of order
        the links tell apart (<Mono>ordersToldApart()</Mono>, one with no type too), and groups the ones whose way
        differs. <Mono>lost</Mono> is a dish that was on a kitchen screen and is on none now; <Mono>dark</Mono> the
        stations new on its way that no screen shows (<Mono>screensOf()</Mono>). The dishes are the live menu&apos;s, as
        the tills send them (<Mono>withSoldMenu()</Mono>). <Mono>effect()</Mono> does this at every venue the flow is in
        use at, with that venue&apos;s setup. The sentences of a flow are <Mono>shared/pos/flowWords.js</Mono>, one for
        the designer and Pepper.
      </P>
      <P>
        A card&apos;s stamp is the flow before and after, by id, the venues using it, and every line and warning on the
        card. A change, a switch and an Undo are refused when dishes came in at a venue and none would any more (
        <Mono>flowReaches()</Mono>). An Undo needs the flow as the change left it and in use nowhere new, and keeps the
        picture as it stands. <Mono>tidied()</Mono> drops what a flow still names that is gone (a deleted station left
        out, a dish, a till), which the save would refuse, and the card says so.
      </P>
      <H3>Order status block</H3>
      <P>
        <Mono>orderStatusHtml()</Mono> in <Mono>shared/screenLayout.js</Mono>. Options: <Mono>board</Mono>{' '}
        (a board station's name; <Mono>orderBoardData()</Mono>), <Mono>show</Mono> both | preparing | ready
        (<Mono>ORDER_SHOWS</Mono>, <Mono>orderShow()</Mono>; one column adds <Mono>is-one</Mono> and{' '}
        <Mono>data-show</Mono>, and its float animation fades instead; migration 237 turned the old{' '}
        <Mono>show_preparing</Mono> false into show ready), <Mono>filter_types</Mono> /{' '}
        <Mono>filter_streams</Mono> (order type and revenue stream names; <Mono>orderFilter()</Mono>, see
        below), <Mono>tile_main</Mono> number | tent |
        table | name and <Mono>tile_lines</Mono> (any of number, tent, table, name, type, source; what each
        tile shows, migration 189 turned the old <Mono>show_names</Mono> into <Mono>tile_lines</Mono>{' '}
        [&apos;name&apos;]), <Mono>layout</Mono> side | stacked,{' '}
        <Mono>ready_first</Mono>, <Mono>preparing_bg</Mono>, <Mono>change_anim</Mono> none | float | fade
        | pop | zoom (<Mono>ORDER_CHANGE_ANIMS</Mono>) and <Mono>change_ms</Mono>. The player keeps the
        changes between fetches (<Mono>orderChanges()</Mono>: numbers in and out of each column, per
        board, kept for <Mono>ORDER_CHANGE_KEEP_MS</Mono> by <Mono>keepOrderChanges()</Mono>) and passes
        them as <Mono>orders.changes</Mono>; the block draws numbers coming in with{' '}
        <Mono>sl-och-in</Mono> and numbers going out in their old place with <Mono>sl-och-out</Mono>, a
        negative animation-delay keeping a redraw mid-animation in step, then draws plain once it is over.
        The designer's Play shows an example change.
      </P>
      <P>
        A tile is drawn by <Mono>orderInfo(order, {'{ main, lines }'})</Mono> in{' '}
        <Mono>shared/orderInfo.js</Mono> (also loaded by the player from <Mono>/lib/orderInfo.js</Mono>):
        the big value (the chosen field, else the first of number, tent, table, name the order has; the
        tile&apos;s <Mono>data-main</Mono> says which), a caption over a tent or table (<Mono>sl-ocap</Mono>),
        then the lines that have a value, never the big one again (<Mono>sl-oline</Mono>, Order 57 / Tent
        12 / Table 4 / the name / the order type / Online or GloriaFood). A name as the big value is drawn
        smaller. The numbers come from <Mono>boardNumbers()</Mono> in <Mono>shared/pos/kitchen.js</Mono>,
        whose entries carry <Mono>number, name</Mono> (online guest, else the till or kiosk name),{' '}
        <Mono>tent, table, type_name, stream, source</Mono>. <Mono>normaliseOrderInfo()</Mono> tidies a saved
        choice; the designer&apos;s What each order shows (<Mono>TileSection</Mono> in{' '}
        <Mono>ScreenDesigner.jsx</Mono>) keeps lines in field order.
      </P>
      <P>
        Showing only some orders: <Mono>orderFilter(o)</Mono> keeps entries whose <Mono>type_name</Mono> is
        in <Mono>filter_types</Mono> and whose <Mono>stream</Mono> is in <Mono>filter_streams</Mono>, by name
        (trimmed, any case; an empty list = every one; both set = both). It runs on the live lists before{' '}
        <Mono>max</Mono>, and on the numbers fading out of a change; the feed itself is the venue&apos;s whole
        list (<Mono>boardFeed()</Mono>, 40 a column), so a filtered board shows at most what fits in those 40.
        The designer&apos;s example numbers aren&apos;t filtered: <Mono>sampleOrders()</Mono> gives them the
        picked order types in turn. Streams are names because boards are shared by every location and each
        has its own streams (as shared kitchen flows match them). A kitchen order keeps its stream:{' '}
        <Mono>stream</Mono> (id) and <Mono>stream_name</Mono> from <Mono>headerFromCheck()</Mono> (the
        check&apos;s <Mono>revenue_stream_id</Mono>, its name from the kitchen config&apos;s{' '}
        <Mono>revenue_streams</Mono>, <Mono>loadKitchenConfig()</Mono>; <Mono>check.stream_set</Mono> is a
        kitchen check event, so the header follows a change) or from <Mono>kitchen.order_in</Mono>{' '}
        (<Mono>onlineSnapshot()</Mono> sends the online order&apos;s Online ordering setup stream; GloriaFood orders
        have none). <Mono>boardNumbers()</Mono> entries carry it as <Mono>stream</Mono>. The designer lists{' '}
        <Mono>order_types</Mono> (active names) and <Mono>order_streams</Mono> (one per name across the
        locations) from <Mono>designerData()</Mono>; <Mono>OrderFilterSection</Mono> /{' '}
        <Mono>NameChips</Mono> in <Mono>ScreenDesigner.jsx</Mono>.
      </P>
      <P>
        How tiles look (<Mono>TileLook</Mono> in <Mono>ScreenDesigner.jsx</Mono>, How each order looks) is
        stored on the block as <Mono>tile_*</Mono> options: <Mono>tile_font</Mono> / <Mono>tile_line_font</Mono>
        (a font role or a listed font; added to <Mono>boardFonts()</Mono>), <Mono>tile_weight</Mono>,{' '}
        <Mono>tile_italic</Mono>, <Mono>tile_upper</Mono>, <Mono>tile_shape</Mono> (<Mono>TILE_SHAPES</Mono>:
        rounded with <Mono>tile_radius</Mono> px, square, pill, circle), <Mono>tile_padding</Mono> (% of the
        number size), <Mono>tile_border_width</Mono> / <Mono>tile_border_color</Mono>, <Mono>tile_shadow</Mono>{' '}
        (<Mono>TILE_SHADOWS</Mono>), <Mono>tile_ready_image</Mono> / <Mono>tile_prep_image</Mono> with{' '}
        <Mono>tile_image_fit</Mono> and <Mono>tile_image_dim</Mono> (a dark layer, <Mono>::before</Mono>), and small
        pictures: <Mono>tile_icon</Mono>, <Mono>tile_type_icons</Mono> (order type name to picture, matched in any
        case; <Mono>tileIcon()</Mono>), <Mono>tile_icon_pos</Mono> (<Mono>TILE_ICON_POSITIONS</Mono>) and{' '}
        <Mono>tile_icon_size</Mono>. <Mono>tileLook()</Mono> in <Mono>shared/screenLayout.js</Mono> turns them into
        custom properties on <Mono>.sl-orders</Mono> (<Mono>--otf</Mono>, <Mono>--otr</Mono>, <Mono>--orimg</Mono>,
        <Mono>--ordim</Mono>, <Mono>--otis</Mono> ...), so a tile is one CSS rule set; each tile wraps its words in{' '}
        <Mono>.sl-otext</Mono> beside an optional <Mono>img.sl-oicon</Mono> (<Mono>data-icon</Mono> on the tile).
        <Mono>tileImageUrls()</Mono> adds the pictures to <Mono>boardImageUrls()</Mono>, so screens load them before
        showing the board and keep them offline.
      </P>
      <P>
        Statuses on tiles: <Mono>shownStatus(o, status)</Mono> merges an entry&apos;s <Mono>status</Mono> with the
        block&apos;s <Mono>status_looks[name]</Mono> (any case; <Mono>hide</Mono>, <Mono>look</Mono>,{' '}
        <Mono>colour</Mono>, <Mono>text</Mono>, <Mono>anim</Mono>, <Mono>lamp</Mono>) unless <Mono>show_status</Mono> is
        false; <Mono>statusHtml()</Mono> draws words inside <Mono>.sl-otext</Mono> and the flag, border, traffic
        light, square and dot over the tile, each a <Mono>.sl-ostat</Mono> with <Mono>--osc</Mono> and{' '}
        <Mono>sl-osa-*</Mono> movement that runs only under <Mono>.sl-board.sl-play</Mono>. With no live orders
        (the designer) the example numbers take <Mono>ctx.statuses</Mono> (designer data) in turn.
        Admin: <Mono>StatusSection</Mono> in <Mono>ScreenDesigner.jsx</Mono>; the Setter&apos;s own look in{' '}
        <Mono>StationModal</Mono> (<Mono>KitchenStation.jsx</Mono>).
      </P>
      <H3>The kitchen test bench</H3>
      <P>
        Store tech → Kitchen screens → Open the test kitchen, and Test it in the flow designer
        (<Mono>KitchenPageButton</Mono> in <Mono>KitchenSection.jsx</Mono>; View is enough) calls <Mono>POST /api/pos/venues/:venueId/kitchen-test</Mono> (pos_setup view) for a
        signed link and opens <Mono>pos.&lt;domain&gt;/?kitchen_test=&lt;token&gt;</Mono> in a new window
        (opened blank before the request, so pop-up blockers allow it). Links come from{' '}
        <Mono>services/previewLinks.js</Mono> (<Mono>makeLink(kind, data, hours)</Mono> /{' '}
        <Mono>readLink(kind, token)</Mono>, HMAC-SHA256 with the sealed <Mono>kiosk_preview_key</Mono> in{' '}
        <Mono>platform_secrets</Mono>), shared with kiosk previews; a link carries its kind, so a kiosk
        preview link never opens the bench and back. Kitchen links last 8 hours.{' '}
        <Mono>GET /pos-api/kitchen-test?token=</Mono> (rate limited, no device) returns{' '}
        <Mono>kitchenTestData()</Mono> (<Mono>services/kitchenSvc.js</Mono>): the kitchen screen config
        (stations, courses, order types, the screen designs as <Mono>looks</Mono> and{' '}
        <Mono>look_default</Mono>, and the venue&apos;s <Mono>sections</Mono> for the designer&apos;s section
        colours), every flow with its links, the venue&apos;s kitchen screens, tables, revenue streams and the
        live menus&apos; dishes (no prices). It only reads. With <Mono>&amp;look=1</Mono> the page is the
        designer&apos;s preview (Screen designs, above).
      </P>
      <P>
        The page (<Mono>pos/src/kitchen/Bench.jsx</Mono>) runs a pretend kitchen in the browser:{' '}
        <Mono>createBench(data)</Mono> in <Mono>shared/pos/kitchenBench.js</Mono> stands in for the
        sequencer and <Mono>/pos-api</Mono> with the same rules (<Mono>kitchenForCheckEvent()</Mono> for
        test till orders as <Mono>lines.sent</Mono> / <Mono>course.fired</Mono> / <Mono>line.voided</Mono>,{' '}
        <Mono>applyKitchenEvent()</Mono> for <Mono>kitchen.order_in</Mono> online orders and the
        screens&apos; taps), its own sequence numbers, sync with reset after Clear all, an activity log, and
        its own flow in use: a screen&apos;s <Mono>kitchen.flow_switched</Mono> through <Mono>submit()</Mono>{' '}
        and the bench&apos;s own <Mono>switchFlow()</Mono> are decided by <Mono>decideFlowSwitch()</Mono> as the
        sequencer decides them (a screen with <Mono>can_switch_flow: false</Mono> refused), every{' '}
        <Mono>sync()</Mono> carries <Mono>flow</Mono>, and <Mono>cfg()</Mono> is <Mono>withFlowInUse()</Mono>{' '}
        over every flow. Test orders are made with <Mono>sendOrder(spec)</Mono> (spec <Mono>tent</Mono>{' '}
        on counter till orders, <Mono>name</Mono> as the till name or the online guest) or made up by{' '}
        <Mono>randomSpec()</Mono> (some counter orders get a tent); a combo&apos;s parts come from{' '}
        <Mono>randomComboParts()</Mono> (<Mono>resolveSteps()</Mono>). Each screen is the real kitchen app
        in a same-origin frame (<Mono>?kitchen_test=&amp;screen=&lt;id&gt;</Mono>,{' '}
        <Mono>BenchScreen.jsx</Mono>), scaled with a CSS transform from a fixed size (tablet 1280 x 800,
        TV 1920 x 1080, upright 800 x 1280). It gets <Mono>window.parent.kdsBench.connect(screenId)</Mono>:
        a transport answering <Mono>GET /pos-api/config</Mono>, <Mono>GET /pos-api/kitchen/sync</Mono>,{' '}
        <Mono>POST /pos-api/events</Mono> (switches too) from the bench, and{' '}
        <Mono>subscribe()</Mono> in place of the socket (<Mono>pos.seq</Mono>, <Mono>pos.config</Mono>).{' '}
        <Mono>bootKitchen(device, benchLink)</Mono> in <Mono>pos/src/kitchen/store.js</Mono> switches the
        store to bench mode: no IndexedDB (<Mono>keep</Mono>), its choices in <Mono>sessionStorage</Mono>{' '}
        (<Mono>maca_kds_bench_&lt;id&gt;</Mono>), no forgetting the device on a 401, so a test never
        touches a real kitchen screen&apos;s data on the same browser. Online / Offline per screen makes its
        transport throw an offline error and fires <Mono>offline</Mono> / <Mono>online</Mono> in its
        frame, so taps wait in the screen&apos;s outbox as they would on Wi-Fi.
      </P>
      <H3>The live kitchen view</H3>
      <P>
        Store tech → Kitchen screens → Open the live view (<Mono>KitchenPageButton</Mono> in{' '}
        <Mono>KitchenSection.jsx</Mono>, as the test bench) calls{' '}
        <Mono>POST /api/pos/venues/:venueId/kitchen-live</Mono> (pos_setup view) for a signed link of kind{' '}
        <Mono>kitchen_live</Mono> (<Mono>kitchenLiveToken()</Mono> / <Mono>readKitchenLiveToken()</Mono> in{' '}
        <Mono>services/kitchenSvc.js</Mono>, 12 hours) and opens{' '}
        <Mono>kitchen.&lt;domain&gt;/?kitchen_live=&lt;token&gt;</Mono>. The page (
        <Mono>pos/src/kitchen/Live.jsx</Mono>, lazy in <Mono>pos/src/App.jsx</Mono>; no service worker
        update reloads, <Mono>main.jsx</Mono>; kept out of <Mono>navigateFallback</Mono>) loads{' '}
        <Mono>GET /pos-api/kitchen-live</Mono>: <Mono>kitchenLiveData()</Mono>, the kitchen screen config
        (stations, flows, courses, order types, the screen designs, no printers) and the venue&apos;s kitchen screens
        from <Mono>pos_devices</Mono> (kind kds, not removed) with their settings, whether a device is linked
        and when it was last seen. It reloads that on a <Mono>pos.config</Mono> or <Mono>pos.revoked</Mono>{' '}
        push (800 ms debounce) and every <Mono>pull.content</Mono> seconds.
      </P>
      <P>
        Orders are followed once for the whole page (<Mono>useKitchenFeed()</Mono>): the socket{' '}
        <Mono>/ws?kitchen_live=&lt;token&gt;</Mono> (a branch in <Mono>config/ws.js</Mono>: the link read
        with <Mono>readLink(&apos;kitchen_live&apos;)</Mono>, its venue checked against its tenant in system
        mode, closed 4003 otherwise; it joins only the venue&apos;s till room <Mono>pos:&lt;venue&gt;</Mono> and
        answers pings) says <Mono>pos.seq</Mono> with kind kitchen. The page pings every{' '}
        <Mono>PING_EVERY_MS</Mono> (25 s, once the server&apos;s <Mono>connected</Mono> message says{' '}
        <Mono>heartbeat: true</Mono>), which keeps the link open through proxies that close quiet ones; no
        answer within <Mono>PONG_WAIT_MS</Mono> (10 s) drops it without waiting for it to close and opens
        another (the kiosk&apos;s heartbeat). The page asks{' '}
        <Mono>GET /pos-api/kitchen-live/sync</Mono> (one request in flight, asked again if a push came
        meanwhile), also every 20 s with the socket open and every 3 s without it. It keeps the orders, the
        sequence each order last changed at, the sequence of the last reset and the server clock offset,
        and drops finished orders after <Mono>STALE_HOURS</Mono> as the screens do.
      </P>
      <P>
        Each screen is the real kitchen app in a frame (<Mono>?kitchen_live=&amp;screen=&lt;id&gt;</Mono>,{' '}
        <Mono>BenchScreen.jsx</Mono> with <Mono>host=&quot;kdsLive&quot;</Mono>), getting{' '}
        <Mono>window.parent.kdsLive.connect(screenId)</Mono>: <Mono>GET /pos-api/config</Mono> answered with
        the config and that screen as its device (version <Mono>live.&lt;config version&gt;.&lt;stamp of the
        device&gt;</Mono>, so a setting change reaches it), <Mono>GET /pos-api/kitchen/sync</Mono> from the
        page&apos;s orders (a reset for 0, a sequence ahead of the page&apos;s or behind its last reset) with the
        flow in use from the page&apos;s own sync (<Mono>feed.flow</Mono>: a switch reaches the frames as a
        change of the feed, not a config reload), and{' '}
        <Mono>POST /pos-api/events</Mono> as below. The link carries <Mono>viewOnly</Mono>, a function the
        store asks at every tap (<Mono>isViewOnly()</Mono> in <Mono>pos/src/kitchen/store.js</Mono>): true
        until the page&apos;s Allow bumping switch is on. Until then <Mono>kitchen()</Mono> refuses every
        kitchen event before it touches the screen (a toast with the link&apos;s <Mono>viewOnlyText</Mono>, once
        while showing). <Mono>switchFlows: false</Mono> keeps <Mono>switchFlow()</Mono> refused whatever the
        switch (<Mono>flowSwitchHere()</Mono>, <Mono>FLOWS_ELSEWHERE</Mono>), and the flow panel shows no
        Switch (<Mono>kds-flow-view-only</Mono>, from <Mono>inLiveView()</Mono>). Choices go to <Mono>sessionStorage</Mono> under{' '}
        <Mono>maca_kds_live_&lt;id&gt;</Mono>; the page&apos;s own (mode, size, across, sound) to{' '}
        <Mono>maca_kds_live</Mono>. Sound plays from the page (<Mono>link.chime</Mono>): a frame can&apos;t
        play sound until it is tapped, and the Sound button or the first tap on the page unlocks it.
      </P>
      <P>
        Full screen: the Fullscreen API on the screen&apos;s card (webkit-prefixed on an iPad), else the
        card fixed over the window (<Mono>data-full</Mono> screen | window); while full the frame fills the
        card at its real size, so the kitchen app lays itself out for it; leaving scales it back without
        reloading the frame. <Mono>&amp;full=&lt;screen id&gt;</Mono> in the address (kept with{' '}
        <Mono>history.replaceState</Mono>) opens with that screen filling the window; Escape leaves the
        window mode. Tests: <Mono>api/test/kitchen-live.test.mjs</Mono>.
      </P>
      <P>
        <strong>Bumping from the live view</strong> (5 Nov 2026): the page shows the Allow bumping switch (
        <Mono>BumpSwitch</Mono>, <Mono>live-bump</Mono>, role switch) when the setup says{' '}
        <Mono>can_bump</Mono>, else a Watch only line (<Mono>live-watch-only</Mono>). It starts off at every
        visit and lives only in memory (<Mono>bumpingRef</Mono>, never stored). Tapping it asks first (
        <Mono>BumpConfirm</Mono>, <Mono>live-bump-confirm</Mono> with <Mono>live-bump-yes</Mono> /{' '}
        <Mono>live-bump-no</Mono>; a second tap on the switch closes the question). As it goes on, a bar (
        <Mono>live-bump-banner</Mono>, with <Mono>live-bump-note-ok</Mono> and <Mono>live-bump-off</Mono>)
        says what it does for <Mono>BUMP_NOTE_MS</Mono> (8 s, or until OK; 6 Nov 2026, it stayed before);
        then the switch and a badge on every screen card (<Mono>live-bump-badge</Mono>, also in full screen)
        say it is on, and either turns it off. A link without <Mono>b</Mono> (made before 5 Nov 2026, or by
        someone with pos_setup view) shows <Mono>WATCH_ONLY</Mono>: open the live view again from Store tech. With it on, a frame&apos;s{' '}
        <Mono>POST /pos-api/events</Mono> goes to <Mono>POST /pos-api/kitchen-live/events</Mono> with the
        screen&apos;s id (a kitchen screen&apos;s device id, or a station id in One per station) and the page
        pulls the orders at once (<Mono>pull</Mono> from <Mono>useKitchenFeed()</Mono>); a refusal of the whole
        batch (403, 404) comes back as every tap refused with its words, and a 401 ends the page. The server
        takes them as device <Mono>live:&lt;screen id&gt;</Mono>, never the real screen&apos;s id: a kitchen
        screen ignores <Mono>pos.seq</Mono> from its own device id, so the real screen would miss the change.
        Who may bump is fixed when the link is made (<Mono>b</Mono> in the signed link, from pos_setup manage):
        the page has no login to check at tap time. At a hub-first location the taps go to the cloud like the
        rest of the page, and the hub&apos;s screens get them when the hub follows the cloud. Tests: the
        bumping tests in <Mono>api/test/kitchen-live.test.mjs</Mono>, the live view bump in{' '}
        <Mono>api/test/gloriafood-kitchen.test.mjs</Mono>.
      </P>
      <P>
        <strong>Order ready boards</strong> (4 Nov 2026) show under the kitchen screens (
        <Mono>BoardsSection</Mono>, <Mono>boardCards()</Mono> in <Mono>Live.jsx</Mono>), each the real screen
        player in live mode in a frame of <Mono>screens.&lt;root&gt;</Mono> (
        <Mono>?board_live=&lt;this link&gt;</Mono>; see Menu screens → Player). The setup&apos;s{' '}
        <Mono>boards</Mono> come from <Mono>kitchenLiveData()</Mono>: <Mono>orderBoardScreens()</Mono> in{' '}
        <Mono>services/screenSvc.js</Mono> (the venue&apos;s menu screens whose board, playlist board or
        wall&apos;s shows an <Mono>order_status</Mono> block, in the Screens page&apos;s order, with size, wall,
        linked, last seen, online and what they show) and the venue&apos;s board stations. As set up: one
        card per such screen (<Mono>&amp;screen=&lt;id&gt;</Mono>, as it shows now, its own design and
        Order status options); One per station, or no such screen: a plain board per board station (
        <Mono>&amp;board=&lt;station id&gt;</Mono>, <Mono>liveBoardConfig()</Mono>: one Order status block
        naming the station), or one of every counter and online order (<Mono>&amp;board=all</Mono>) when the
        flow has no board station. A frame takes the screen&apos;s own shape (at most 560 px tall; a screen
        turned on its side is drawn upright), follows the numbers itself (<Mono>/screen-api/live/orders</Mono> on its
        pull time and on <Mono>kitchen.board</Mono>; board, playlist and menu changes on its screen&apos;s
        rooms) and has its own Full screen. The socket&apos;s <Mono>board_live</Mono> branch in{' '}
        <Mono>config/ws.js</Mono> reads the link (<Mono>readLink(&apos;kitchen_live&apos;)</Mono>), checks its
        venue against its tenant and a named screen against the venue, then joins that screen&apos;s rooms (
        <Mono>screen:</Mono>, <Mono>screens:</Mono>, <Mono>screens-t:</Mono>, <Mono>menus:</Mono>) or only{' '}
        <Mono>screens:&lt;venue&gt;</Mono>; the paired-screen branch skips a <Mono>board_live</Mono>{' '}
        connection. Tests: <Mono>api/test/kitchen-live.test.mjs</Mono>, the live view test in{' '}
        <Mono>api/test/system-paths.test.mjs</Mono>.
      </P>
    </section>
  )
}
