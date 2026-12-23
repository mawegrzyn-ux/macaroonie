// src/pages/help/local-info.jsx
// The Help page's "Local Info" section. Help.jsx gathers every file in this
// folder (except parts.jsx) and shows them by order, then id.
import { H2, H3, P } from './parts.jsx'

export const id = 'local-info'
export const label = 'Local Info'
export const order = 30

// ── LOCAL INFO ──────────────────────────────────
export function Section() {
  return (
    <section id="local-info" data-help="">
      <H2>Local Info</H2>
      <P>
        <strong>Local info</strong> (under Home in the menu) says what is coming up around your venue: the
        weather, roadworks and traffic, local events, and incidents, so you can see whether it matters for
        how many people you need. Pepper looks most of it up by itself on a schedule; anything else your
        team types in by hand.
      </P>
      <H3>What is coming up</H3>
      <P>
        The line under the page&apos;s name is about the next seven days. Warnings come first (&ldquo;Warning: heavy rain
        on Thursday&rdquo;), then what else is on nearby. A calm week says so. Ordinary weather isn&apos;t mentioned
        there, only weather that stands out. An amber or blue line below it shows when something Pepper looks up
        didn&apos;t work last time, or when nothing is set up for the venue yet or all of it is switched off, with a button that takes you there (<strong>See why</strong>,{' '}
        <strong>Set it up</strong> or <strong>Switch it on</strong>).
      </P>
      <H3>The calendar and the list</H3>
      <P>
        The page shows a month calendar and opens at this week. Each day shows its weather as the
        condition&apos;s icon (sun, cloud, rain, snow and so on) with the high and low: filled once the day is
        recorded, a dashed outline while it is a forecast, and red for a weather warning (heavy rain or snow, a
        storm, strong wind), amber for weather worth knowing (fog, drizzle, rain or snow, a strong breeze), grey
        otherwise. Under it each entry shows its icon (see <strong>Icons</strong> below) and title, in red for a
        warning, amber for worth knowing and grey for info, up to three a day and then how many more. When the
        calendar is too narrow for titles, each day shows the icons alone: one for each icon its entries use
        (entries with the same icon share one), with how many when there is room, then + and the number of
        entries that don&apos;t fit. Tap a day to see everything on it, weather first, then incidents, traffic and
        events, loudest first, and to add an event on that day. Switch to <strong>List</strong> for the same
        entries day by day.
      </P>
      <P>
        The page shows the venue picked in the bar at the top, with the events saved for every venue. Tick{' '}
        <strong>Every venue</strong> to see all your venues together (the bar then says Every venue; untick it to
        go back to one). The arrows move between months and <strong>Today</strong> brings you back to today. The
        page remembers the month and where you had scrolled to while you use the app, so coming back from another
        page lands where you were. Today is the venue&apos;s own day, whatever the clock on your device says.
      </P>
      <H3>Sales on the calendar</H3>
      <P>
        If you may see sales, each day on the calendar ends with that day&apos;s sales: the total after
        discounts with VAT in (for our till, the Net sales on its Z report) from every channel you may see.{' '}
        <strong>Till</strong> and <strong>Kiosk</strong> show to people with Till reports,{' '}
        <strong>Online orders</strong> to people with Online orders, and <strong>GloriaFood</strong> and the
        other till you import from (shown by its name, such as <strong>Loyverse</strong> or{' '}
        <strong>Square</strong>) to people with Cash-up or Till reports. Wide calendars show the whole
        figure (£1,240), narrower ones a short one (£1.2k). Today&apos;s figure is grey: it is the
        sales so far. A past day in grey is still waiting for a figure, for example a till that hasn&apos;t sent
        its day yet or an import that hasn&apos;t caught up; with nothing in yet it reads{' '}
        <strong>Waiting</strong> rather than a 0. Days to come show the forecast: the manager&apos;s figure
        where entered, else Pepper&apos;s (marked with Pepper&apos;s sparkle), in grey italics, to people
        who may see the forecast (see Sales forecast). Tap a day and its window
        starts with <strong>Sales</strong>: each channel&apos;s figure, the total, what is still waiting and why,
        and with <strong>Every venue</strong> each venue&apos;s figure. With Every venue ticked the calendar shows the
        group&apos;s total, unless your venues use more than one currency: then it asks you to untick it (the
        day window still lists each venue in its own money).
      </P>
      <P>
        Untick <strong>Sales</strong> beside Calendar and List to hide the figures on the calendar (this browser
        remembers your choice); the day window keeps them. Tips,
        service charges, delivery fees and gift vouchers sold are not sales, and refunds are not taken off, so
        the figure can differ from Cash-up or the Online orders page. While Macaroonie is being tested the
        figures include the till&apos;s test sales (made on the Test data page), and the day window says so. If
        you see no figures, your role has none of Till reports, Online orders and Cash-up; with only some of
        them you see those channels, and the day window says it shows only the channels you may see.
      </P>
      <H3>What Pepper looks up</H3>
      <P>
        <strong>What Pepper looks up</strong> at the top lists what is looked up for the venue, each one a sentence
        (&ldquo;Weather for Ware, every day&rdquo;) with when it last looked, when it looks again, and whether it is switched off or
        didn&apos;t work. Tap one to open it: <strong>Look now</strong> looks straight away and shows what it found on the
        calendar in a minute or two, <strong>Change</strong> changes what it looks for, where and how often, and{' '}
        <strong>Switch off</strong> stops it and keeps what it found. What Pepper learned from your team and{' '}
        <strong>Delete future entries</strong> are folded below, each with a line that says how it stands. At the end,{' '}
        <strong>Stop looking this up and delete it</strong> takes away everything it found as well, past days
        included; it asks first. <strong>Add something to look up</strong> adds another. When the page shows every
        venue, pick the venue at the top of the list.
      </P>
      <P>
        The <strong>Weather</strong> needs only a place (&ldquo;Ware, Hertfordshire&rdquo;) and fills the next seven days from the
        Open-Meteo forecast, day by day and hour by hour, with no account or key needed. Once a day or an hour has
        passed, the weather it had is recorded (Open-Meteo&apos;s figures for the venue&apos;s spot, from
        weather models run on what was observed, not a weather station on the street) with what was
        forecast for it kept beside it; each look reads the last seven days again too, so one that looks every week
        still records every day. A weather entry says <strong>Forecast</strong> until its day is over, then{' '}
        <strong>Recorded</strong> with <strong>Forecast was</strong> underneath, and{' '}
        <strong>By the hour</strong> opens its hours: recorded hours grey, forecast hours dashed with the
        chance of rain. Looking every few hours keeps today&apos;s hours freshest.
      </P>
      <P>
        For <strong>Traffic</strong>, <strong>Events</strong> and <strong>Incidents</strong> Pepper searches the web
        around a place you give. You can add words in <strong>Also look for</strong> (markets, football matches) and
        keep it to one website, like your local paper. What it finds is kept with a link to where it was found. Each
        one looks every day (early in the morning), every few hours, or every week (early on Mondays). If a look
        fails (a place the map doesn&apos;t know, or the search couldn&apos;t run), it says <strong>Didn&apos;t
        work</strong>, the reason is there when you open it, and it tries again at its next time.
      </P>
      <H3>Icons</H3>
      <P>
        Traffic, Events and Incidents each show an icon, which you can change: open{' '}
        <strong>What Pepper looks up</strong>, tap the one you mean, then <strong>Change</strong> and{' '}
        <strong>Pick another</strong> (a music note for gigs, a trophy for football, roadworks, a flood and so on),
        and <strong>Save changes</strong>. Everything it finds shows that icon on the calendar, the list, a day&apos;s
        window and Home&apos;s week ahead, so add one for each kind of event (one for gigs, one for football) to tell
        them apart at a glance. When two of them find the same thing and Pepper puts their reports together (see
        The same event found more than once), the entry shows the icon of the one whose report is kept on
        show; the other&apos;s icon shows beside its report under it. <strong>The usual one</strong> is
        the kind&apos;s own icon: a cone for traffic, a calendar for events, a warning sign for incidents.
        Entries you type in yourself show their kind&apos;s icon (a cone for a traffic entry, a warning sign
        for an incident). The weather has no icon to pick: each day shows its own weather.
      </P>
      <H3>Your own events</H3>
      <P>
        <strong>Add an event</strong> records anything you know is coming: a street market, a festival,
        a planned road closure, an inspection. Give it a day (or a first and last day), say how much it matters
        (info, worth knowing or a warning) and, if you like, a time, a place, details and a link (a web address,
        such as www.example.com). It is for the venue you are at unless you pick another or every venue. An event
        you typed in can be changed and deleted. What Pepper found can&apos;t be changed: <strong>Hide</strong> it
        instead, and it stays hidden even when it is found again. Tick <strong>Hidden</strong> to see hidden ones
        too, with <strong>Show</strong> to bring one back.
      </P>
      <H3>Deleting entries in bulk</H3>
      <P>
        In <strong>What Pepper looks up</strong>, open one and tap <strong>Delete future entries</strong> (its line
        says how many there are from today on). Pick the first day (today at the earliest) and, if you like, a last
        day; leave it at <strong>No end</strong> for everything from that day on. Before you delete it counts what
        was found in those days: the entries that will be deleted, the ones people flagged as relevant or not (these
        are hidden instead, so Pepper keeps learning from the flags), and the ones someone already hid (these stay
        hidden, so they aren&apos;t added again). An entry counts by the day it starts. Tap <strong>Delete N
        entries</strong>, then <strong>Yes, delete</strong>. Past days are never touched. Some of the same things can
        be found again at the next look: switch it off first if you want them to stay gone.
        If another search found the same event too (see The same event found more than once), its report stays on
        the calendar in its place, and the count says how many; reports that sit under another entry are left as
        they are.
        You can also ask Pepper, for example "delete the traffic entries for Ware from next Monday" or
        "clear everything mentioning the marathon": it can pick a venue (or only the events saved for every
        venue), what one search found, typed-in entries or found ones, kinds, severities, words and days, and shows a card
        with how many and the first few before anything is deleted.
      </P>
      <H3>Relevant or not relevant</H3>
      <P>
        Everything Pepper looked up (not the events you type in) has two buttons on its row: a thumbs up
        for <strong>Relevant</strong> and a thumbs down for <strong>Not relevant</strong>, each with how many of
        your team picked it. They're on the list, in the day window and on the dashboard card, where
        they show as the thumbs and their counts. Tap one to add your flag, tap it again to take it off, or
        tap the other to change your mind. Everyone has their own flag, so the counts are the team's view: a
        road closure across town that five people marked not relevant probably isn't. A flag changes nothing
        on the calendar (hide an item to take it out of view); it tells Pepper what your venue finds useful.
      </P>
      <H3>Saying why you flagged it</H3>
      <P>
        When you flag something, a box opens under the buttons asking why. Type a short reason (up to 200
        characters) and press <strong>Save note</strong>, or <strong>No note</strong> to leave it at the flag.{' '}
        <strong>Say why</strong> opens the box again later, and once you have a note the button reads{' '}
        <strong>Change your note</strong>: change the words, or empty the box and press{' '}
        <strong>Take the note off</strong>. Your note shows under the buttons as <strong>Your note</strong>;
        other people's notes show under it with their names. A note belongs to its flag: switch to the other
        thumb and the old note goes (the box opens again for the new reason), and taking your flag off takes
        the note with it. Like a flag, a note changes nothing on the calendar. Pepper reads the notes when it
        learns from the flags and gives a reason more weight than a thumb alone, so "too far away" or "our
        regulars go every year" tunes the search better than a flag with nothing said.
      </P>
      <H3>Pepper learns from the flags</H3>
      <P>
        For <strong>Traffic</strong>, <strong>Events</strong> and <strong>Incidents</strong>, Pepper reads
        the flags on what was found and works out what the search should look for and what it should leave
        out (say, farmers markets in Ware yes, events in London no). It does this before the next
        look whenever a flag was added, changed or taken off since it last learned, and the search then uses
        those words beside your own <strong>Also look for</strong> words, which always stay. Open one in{' '}
        <strong>What Pepper looks up</strong> and tap <strong>What Pepper learned from your team</strong> to see the
        flags and what Pepper learned (<strong>Looks for</strong>, <strong>Leaves out</strong>, and a sentence on
        why). <strong>Learn now</strong> does it straight away instead of waiting for the next look, and{' '}
        <strong>Forget what Pepper learned</strong> (it asks first) puts the search back to your own words until new
        flags come in. To keep a search exactly as you set it, untick <strong>Learn from your team&apos;s flags</strong>{' '}
        under Change: the flags still show. If every flag is taken off, it forgets what it learned at
        its next look, and changing it to another kind starts afresh. A weather forecast has no search to tune,
        so flags on the weather are only shown. Pepper reads the 60 most recently flagged findings; learning
        counts towards the group&apos;s Pepper allowance like the searches do (Learn now also towards your own
        daily share). If it couldn&apos;t learn before a look, the reason shows there and the look goes
        ahead with what it learned before.
      </P>
      <H3>The same event found more than once</H3>
      <P>
        Different searches and websites often report the same thing in other words: "Ware Christmas lights
        switch-on", "Christmas lights in Ware" and "Festive lights night" can all be one evening. After each
        look for <strong>Traffic</strong>, <strong>Events</strong> or <strong>Incidents</strong> (Look now
        included), Pepper compares what was just found with what the venue already has of that kind
        around the same days, and puts the reports of one event or incident together into one entry. The
        entry shows once on the calendar, the list, the dashboard card and Home, with <strong>2 other reports
        of this</strong> under it: tap that to see each report as it was found, with its days, place and source
        link. Things that are only alike stay apart (two different markets, a quiz night held every week, two
        events at the same place), and so does anything more than a day apart.
      </P>
      <P>
        The report kept on show is the loudest (a warning before a notice), then the one that runs longest, then
        the first found. If someone hid one of the reports, the whole entry stays hidden. Flags on the reports
        move to the entry (each person's latest flag counts), and every search with a report in it learns from
        them. A report shown under an entry can't be hidden, flagged or deleted on its own: change the entry
        instead. If Pepper put two different things together, open the reports and tap <strong>Not the
        same</strong> on the one that doesn't belong, then <strong>Yes, on its own</strong>: it becomes an entry
        of its own again and is never put together with anything after that (people with Local info Manage can
        do this). In <strong>What Pepper looks up</strong>, each one says how many things it found sit under another
        entry; if Pepper couldn't compare them, the reason shows there, what was found still counts, and
        whatever wasn't compared is looked at after the next look. Weather is never merged (each day's forecast
        is one entry already), and neither are the events you type in. Comparing counts towards the group's
        Pepper allowance like the searches do.
      </P>
      <H3>On dashboards</H3>
      <P>
        The <strong>Local info</strong> card (Add a card, under Local info) shows the week ahead from the
        dashboard's selected day. Its options can flip it to <strong>Look back</strong> (the week up to the
        selected day, handy next to the cash and rota cards) and hide any of the four kinds.{' '}
        <strong>Home</strong> shows the coming week for its venue (see Home: This week). You can also ask
        Pepper things like "what's on around Ware this weekend?": it reads the same entries, or tell it to look something up now.
      </P>
      <H3>Who can do what</H3>
      <P>
        Local info is its own module in Roles and access. <strong>View</strong> sees the calendar, the list and the card and
        can flag what was found as relevant or not; <strong>Manage</strong> adds events, hides entries,
        sets up what Pepper looks up, uses Learn now and Forget, and deletes entries in bulk. Pepper&apos;s searches count
        towards the group's monthly Pepper allowance (what Pepper reads and writes, plus 2,500 units for
        each web search it makes, up to five a look); the weather doesn't. The sales on the calendar follow
        Till reports, Online orders and Cash-up, not Local info (see Sales on the calendar).
      </P>
    </section>
  )
}
