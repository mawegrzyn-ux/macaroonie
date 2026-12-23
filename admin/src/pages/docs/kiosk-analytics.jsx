// src/pages/docs/kiosk-analytics.jsx
// The Docs page's "Kiosk analytics & journeys" section. Docs.jsx gathers every file in this
// folder (except parts.jsx) and shows them by order, then id.
import { H2, H3, P, Mono, DataTable } from './parts.jsx'

export const id = 'kiosk-analytics'
export const label = 'Kiosk analytics & journeys'
export const order = 290

export function Section() {
  return (
    <section id="kiosk-analytics" data-doc="">
      <H2>Kiosk analytics &amp; journeys</H2>
      <P>
        Migrations 208 and 401. Each kiosk records every guest visit as a stream of events with enough in it to play the
        visit back, step by step, on the kiosk app itself; the API sums each visit up on arrival and the admin
        page (Store tech → Kiosk analytics, <Mono>/pos/kiosk-analytics</Mono>, Till reports view) reports on
        them and plays them back. The rules live once in <Mono>shared/kioskJourney.js</Mono>, used by the
        kiosk, the API and the admin.
      </P>
      <H3>The event stream</H3>
      <P>
        A visit is <Mono>{'{ id (ULID), started_at, design_id, stream_id, config_version, app_version, copies, copies_changed, truncated, names, events }'}</Mono>.
        Every event has <Mono>t</Mono> (ms since the start, in order) and a kind <Mono>k</Mono>:
      </P>
      <DataTable
        head={['Kind', 'Fields', 'Meaning']}
        rows={[
          ['v', 'p (patch), d (keys removed)', 'What the kiosk shows changed: a patch of the flat view (diffView() / applyPatch()). The first v holds the whole view.'],
          ['tap', 'x, y, el, id, ref, hit', 'A touch at x, y (CSS px of the kiosk\'s viewport) on el (the element\'s aria-label or words, after the change), id (data-testid), ref (an item, section or option id). hit 1 = something answered, 0 = nothing answers there, 2 = it was disabled.'],
          ['swipe', 'x, y, x2, y2, ms, el, id', 'A drag of 24 px or more.'],
          ['scroll', 's, x, y', 'A scrolling box moved: s is its path of child indexes from .k-root (boxPath() / boxAt()), recorded at most every 150 ms.'],
          ['vp', 'w, h, b, p, z', 'The kiosk\'s viewport size (at the start and on a resize); p: the screen\'s own size in real pixels [w, h] (screen size times devicePixelRatio, turned the way the page is) and z: the zoom the kiosk is really shown at (its own, kioskZoomNow(), times a computer browser\'s own zoom, outerWidth over innerWidth, which is taken out of p), both from screenFacts(); w, h and every touch are in the kiosk\'s layout pixels (layoutWindow(), layoutPoint()); and b: the kiosk\'s box in it, [x, y, w, h] (bars on a screen of another shape; kept inside the window by cleanVisit(), left off when broken). A replay places the kiosk by it (useReplayBox()).'],
          ['end', 'why', 'done (the order number screen), guest (Start again), timeout ("Still there?" unanswered), left (45 s untouched on the start screen), interrupted (reloaded mid-visit), preview.'],
        ]}
      />
      <P>
        The flat view (<Mono>viewOf()</Mono> in <Mono>pos/src/kiosk/journey.js</Mono>): <Mono>screen</Mono>,{' '}
        <Mono>section</Mono>, <Mono>orderType</Mono>, <Mono>lang</Mono>, <Mono>reach</Mono>, <Mono>prefs</Mono>,{' '}
        <Mono>basket</Mono> (entries with item_id, qty, selection, key), <Mono>builder</Mono>,{' '}
        <Mono>details</Mono> (the name and tent number as lengths only), <Mono>detailStep</Mono>,{' '}
        <Mono>method</Mono>, <Mono>result</Mono> (order number, provisional, pending, total, check id),{' '}
        <Mono>error</Mono>, <Mono>toast</Mono>, <Mono>link</Mono>, <Mono>value</Mono> (the basket in pence),{' '}
        <Mono>menus</Mono> (the menus on for this guest, null = every menu), <Mono>off</Mono> (dishes sold out) and{' '}
        <Mono>ui:&lt;key&gt;</Mono> for what screens keep to themselves. <Mono>names</Mono> maps ids to the
        names the guest saw (dishes, sections, order types, tags, languages) so steps read in words after the
        menu changes.
      </P>
      <H3>Recording on the kiosk</H3>
      <P>
        <Mono>startJourneys()</Mono> (from <Mono>KioskApp.jsx</Mono>, never in a preview, a share link or a
        replay, and not when the design's <Mono>behaviour.record_journeys</Mono> is false) subscribes to the
        store (<Mono>subscribeKiosk()</Mono>) and records the difference after every change, plus touch, drag
        and scroll listeners on the document (capture). A visit starts at the first touch or an order starting
        and ends at <Mono>restart(why)</Mono> (the store keeps <Mono>{'ended: { why, n }'}</Mono>; every caller
        passes its reason), or after 45 s untouched on the start screen. The visit being recorded is kept in{' '}
        <Mono>localStorage</Mono> <Mono>kiosk_journey_open</Mono> so a reload sends it as interrupted;
        finished visits wait in <Mono>kiosk_journeys</Mono> (up to 40 or 2.5M characters, oldest dropped) and go
        in batches of 5 (1.5M characters) to <Mono>POST /pos-api/kiosk/journeys</Mono> a second after a visit
        finishes, 5 s after the kiosk opens and every 60 s (kept on any other failure, so an offline kiosk sends them later). A 400 or 413 drops the batch (it would be refused again). Past 6000
        events a visit keeps only its view changes (<Mono>truncated</Mono>).
      </P>
      <P>
        Screens' own state that changes what the guest sees goes through{' '}
        <Mono>useJourneyState(key, init, {'{ save, load }'})</Mono> instead of <Mono>useState</Mono>: the
        dish being built (<Mono>dish.sel</Mono>, <Mono>dish.qty</Mono>), a combo's picks, page and opened steps
        (<Mono>combo.*</Mono>), option groups (<Mono>og.&lt;item&gt;.&lt;choice&gt;.&lt;depth&gt;</Mono>), the
        Start again and language sheets, the allergens sheet, the idle warning, the card step. Privacy: the
        kiosk's keyboard and number pad carry <Mono>data-jprivate</Mono>, so a touch there is recorded at the
        keyboard's middle with el <Mono>keyboard</Mono>; nothing typed is ever in a view.
      </P>
      <H3>What the guest saw (migration 401)</H3>
      <P>
        A visit names what the kiosk was showing, it never copies it. <Mono>kioskConfig()</Mono> gives a paired
        kiosk <Mono>{'copies: { design_version_id, release_ids }'}</Mono>: the design&apos;s newest copy (read in the
        same statement as the design; null for the standard look, a group with no design) and the menu releases its
        menus were read from (each menu&apos;s <Mono>release_id</Mono>). The recorder keeps them as the visit opens; a
        config that brings another design, or another release of a menu on for the guest, while they are past the start
        screen sets <Mono>copies_changed</Mono>. <Mono>saveVisits()</Mono> stores them whole or not at all
        (<Mono>kiosk_sessions.design_version_id</Mono>, <Mono>release_ids</Mono>, <Mono>copies_changed</Mono>): one
        that isn&apos;t the tenant&apos;s, or a menu deleted before the visit arrived, leaves{' '}
        <Mono>release_ids</Mono> null, as for visits from before, which play back with what is live.
      </P>
      <P>
        <Mono>kiosk_design_versions</Mono> (id, tenant_id, design_id, name, settings, saved_by, saved_at; forced RLS)
        holds a copy of a design each time its name or settings change, one per change, made by the trigger{' '}
        <Mono>trg_kiosk_design_version</Mono> on <Mono>kiosk_designs</Mono>, so a route, a migration or an undo to
        come can&apos;t miss one. A design&apos;s newest row is the design as it is. <Mono>design_id</Mono> goes null
        when the design is deleted, and its visits still play back. No route reads the table yet (the designer&apos;s
        undo will). Menu releases are the menus&apos; own copies and are never removed, except with their menu.
      </P>
      <DataTable
        head={['Kept', 'How long']}
        rows={[
          ['A visit\'s events (its playback)', '90 days.'],
          ['A visit\'s summary', '400 days.'],
          ['A design\'s copy', 'While it is its design\'s newest, and while a visit that can still be played back used it; else until 400 days after the design moved on from it (its design deleted: 400 days after it was saved).'],
        ]}
      />
      <H3>Storing and summing up</H3>
      <P>
        <Mono>kiosk_sessions</Mono> (primary key tenant_id + id, forced RLS): venue, device, design and
        revenue stream (kept only when they are the tenant's, the stream also the venue's), started / ended,
        the summary columns (outcome, furthest, last_screen, order_no, check_id, total_pence,
        basket_value_pence, items_added, taps, dead_taps, lang, event_count, truncated), and{' '}
        <Mono>summary</Mono>, <Mono>names</Mono>, <Mono>viewport</Mono>, <Mono>events</Mono> (jsonb).{' '}
        <Mono>services/kioskJourneySvc.js</Mono>: <Mono>cleanVisit()</Mono> checks the shape (a ULID id,
        started within the last 31 days, at most 8000 events and 3M characters, times clamped into order, at
        most 6 hours), <Mono>saveVisits()</Mono> stores with <Mono>ON CONFLICT DO NOTHING</Mono> (a visit sent
        twice is stored once; the reply lists every id the kiosk may forget) and works the summary out itself
        with <Mono>summariseJourney()</Mono>; one that can&apos;t be read is refused by itself, and half an emoji or
        a null character is made safe, so neither costs the visits sent beside it. The device, venue and tenant come from the kiosk's pairing, never
        the body. The device route is kiosk only (403 for other kinds), 8 MB body, 60 a minute.{' '}
        <Mono>cleanUpJourneys()</Mono> (the hourly AI clean-up job): events cleared after 90 days
        (<Mono>events_cleared_at</Mono>), rows deleted after 400, and the design copies nothing needs any more.
      </P>
      <DataTable
        head={['Function (shared/kioskJourney.js)', 'Does']}
        rows={[
          ['applyPatch() / diffView()', 'The view stream both ways.'],
          ['frameAt(events, t)', 'The view at a moment, the scroll places since the last screen or dish change, the viewport (with the recorded box b, pixels p and zoom z) and the touches shortly before (the player draws them, and sends the box with kiosk.replay).'],
          ['journeySteps(events, names)', 'The visit as steps in words: opened a section or a dish, added / changed / removed / took off, left a dish without adding it, asked / answered "Still there?", asked to start again and kept ordering, card declined, order placed; touches (a touch is folded into the change it caused within 700 ms; a touch on nothing never is), typing on the keyboard and scrolling each folded into one step. Going back to the start screen clears the order without counting removals.'],
          ['summariseJourney(events, { names })', 'outcome, duration_ms, furthest (STAGES), last_screen, time per screen (a dish being built counts as its own screen, dish), sections, items (views, view time, adds, qty, removed, left), the order, first_add_ms, order_ms, cancels, taps, dead_taps, swipes, scrolls, languages, reach, allergens.'],
          ['overviewOf(sums)', 'The overview from the sums: tiles, the funnel, outcomes, where guests gave up, time per screen, changes of mind, dishes, by hour, by kiosk; shares, averages, labels and the order of every list (a tie goes by its key).'],
          ['sumJourneys(rows) / aggregateJourneys(rows)', 'The same sums over visits read one by one, and overviewOf() of them: the rule the database\'s sums are tested against.'],
        ]}
      />
      <P>
        The overview is added up in the database: <Mono>overviewSums(tx, {'{ where, tz }'})</Mono> in{' '}
        <Mono>services/kioskVisitSql.js</Mono> gives <Mono>sumJourneys()</Mono>&apos;s shape in one statement, so every
        figure is of the same visits while more arrive. 200,000 visits take about 2 seconds (about 6 on one core) and a
        week at a busy venue a fraction of one; there is no cap. It reads each summary once
        (<Mono>jsonb_to_record()</Mono>) and adds known keys up as plain sums (<Mono>STAGES</Mono>,{' '}
        <Mono>SCREEN_LABELS</Mono>, <Mono>CANCEL_KEYS</Mono>, the kiosk&apos;s languages), with the transaction&apos;s JIT
        off. What a figure counts (<Mono>VISIT</Mono>: ordered, opened a dish, last screen, left in the basket) is
        written once there, for the overview and the report builder&apos;s Kiosk visits. A new figure goes into{' '}
        <Mono>sumJourneys()</Mono> and <Mono>overviewSums()</Mono> together: <Mono>kiosk-analytics-sums.test.mjs</Mono>{' '}
        compares every one over 420 made-up visits.
      </P>
      <H3>Report and playback API (/api/pos/kiosk-analytics, routes/kioskAnalytics.js)</H3>
      <DataTable
        head={['Route', 'Returns']}
        rows={[
          ['GET /venues/:venueId?from&to&device_id&design_id', 'The overview for the days in the venue\'s time (at most 92 days, every visit in them), with the venue\'s kiosks and the designs.'],
          ['GET /venues/:venueId/sessions?...&outcome&limit&offset', 'The visits newest first without events; total from the same statement (count(*) OVER ()).'],
          ['GET /sessions/:id', 'One visit: session, summary, names, viewport, events, notes, and replay { url, as_seen, design_id, design_name }: a kiosk preview link with &replay=1, or null when the events are cleared or no design is left. as_seen true: the link names the visit (previewToken({ visitId })), and GET /pos-api/kiosk-preview answers with visitConfig(): the design\'s copy and exactly the visit\'s menu releases (loadMenuVersions({ releaseIds })), sold out left to the recording. False (a visit without copies): the visit\'s design at its venue and stream as it is now, or the kiosk\'s design now when it was deleted, menu live. notes say what can\'t be shown: a design or menu that changed mid-visit, menus on for the guest (the view\'s menus) deleted since, and for a visit without copies that things are as they are now.'],
        ]}
      />
      <H3>Playback</H3>
      <P>
        The kiosk app with <Mono>&amp;replay=1</Mono> boots with <Mono>bootReplay()</Mono> (no service worker,
        no recording, posted designs ignored) and <Mono>listenForReplay()</Mono>: the player posts{' '}
        <Mono>{'{ type: \'kiosk.replay\', view, scroll }'}</Mono>, the kiosk writes the view into its store
        (<Mono>replayView()</Mono>: the name and tent as dots, the guest&apos;s <Mono>menus</Mono> as{' '}
        <Mono>menuIds</Mono>, <Mono>off</Mono> as what is sold out), hands <Mono>ui:</Mono> values back through{' '}
        <Mono>useJourneyState()</Mono>, puts scroll boxes where they were, and answers{' '}
        <Mono>{'kiosk.replayed { missing }'}</Mono> (dishes not on the menu it plays back with). As they are now even
        in an as-seen playback, since nothing keeps copies of them: offers, taxes, order types, order flows and
        charges, ways to pay, loyalty and vouchers, tags and the allergen notice, translations, fonts, the option
        group library (layout, pictures, choices in a choice) and pictures deleted from Media. Timers that would move the
        screen on by themselves (the order number countdown, the idle warning) check <Mono>s.replay</Mono>; a
        cover (<Mono>k-replay-cover</Mono>) takes every touch. The admin player
        (<Mono>pages/KioskAnalytics.jsx</Mono>: <Mono>VisitPlayer</Mono>, <Mono>KioskFrame</Mono>,{' '}
        <Mono>StepList</Mono>) scales the frame to the visit's viewport, posts a frame whenever the view or the
        scroll places change, draws touches in an SVG over it, and plays at 1x to 8x with long pauses (over
        2.5 s) shortened.
      </P>
    </section>
  )
}
