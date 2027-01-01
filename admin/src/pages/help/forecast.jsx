// src/pages/help/forecast.jsx
// The Help page's "Sales forecast" section (the forecast area,
// docs/FORECAST.md). Help.jsx gathers every file in this folder (except
// parts.jsx) and shows them by order, then id.
import { H2, H3, P, InfoBox } from './parts.jsx'

export const id = 'forecast'
export const label = 'Sales forecast'
export const order = 162

// ── SALES FORECAST ─────────────────────────────────
export function Section() {
  return (
    <section id="forecast" data-help="">
      <H2>Sales forecast</H2>
      <P>
        <strong>Forecast</strong> (main menu, under Money) is where a venue&apos;s manager writes down what
        they expect each day to take, week by week, beside what the same days took last year and what they are
        actually taking. The figures are sales after discounts with VAT in, the same figure as the sales on the
        Local info calendar. Pick the venue at the top and move between weeks with the arrows, the date or{' '}
        <strong>This week</strong>.
      </P>

      <H3>The week</H3>
      <P>
        The <strong>Week</strong> tab has the seven days and the week across, and four rows down the side:{' '}
        <strong>Pepper</strong>, Pepper&apos;s own figures (below); <strong>Yours</strong>, the figures you
        type, in whole pounds; <strong>Last year</strong>, the same weekday 52 weeks back (a holiday is matched
        to the same holiday last year: Christmas Eve to last Christmas Eve, Easter Monday to last Easter
        Monday, and that day&apos;s date shows under its figure); and <strong>Actual</strong>, the sales so far today, the day&apos;s sales on the
        days gone, <strong>Waiting</strong> where a figure isn&apos;t in yet (a day&apos;s detail, below, says why), and
        nothing on the days to come. The Week column adds each row up. Under each day&apos;s name are its
        holiday or special day, if any, and <strong>Closed</strong> when the venue&apos;s opening times close it. Type your figures and tap{' '}
        <strong>Save</strong>; <strong>Discard</strong> goes back to what is saved. If you move to another week
        or venue before saving, the page asks whether to save or discard first.
      </P>
      <P>
        Below those, each day&apos;s name has the day&apos;s <strong>weather</strong> from Local info (its icon
        and the day&apos;s high, red for a weather warning, amber when worth knowing) and one{' '}
        <strong>mark</strong> shaped by the loudest of the day&apos;s Local info entries and its weather: a red
        triangle for a warning, a filled amber dot for worth knowing, a hollow ring for other entries. So a
        weather warning has its triangle too, not only its colour. Today and the
        days to come also have the <strong>bookings pace</strong>: the covers booked against the usual (on a
        holiday, last year&apos;s) by the same point, as Pepper read them for its latest figures, such as{' '}
        <strong>+18%</strong>, <strong>-10%</strong> or <strong>Usual</strong>; a day where few covers are
        usually booked by then has none. A line under the grid says all of this in words, with when Pepper read
        the bookings, and leaves out what you can&apos;t see and the pace when no day shows it. Tap a day&apos;s name for the entries themselves.
        The weather and the entries show only to people with <strong>Local info</strong> View, as on the Local
        info calendar.
      </P>
      <P>
        A day&apos;s figure can change until the day starts, at the venue&apos;s day start (04:00 unless the
        till is set otherwise): from then on the day shows <strong>Started</strong> (or{' '}
        <strong>Today</strong>) and its figure is locked, so what you expected stays on record beside what
        happened. If someone else saves the same week on another device while you are typing, your save is
        refused and the page loads their figures: type yours again.
      </P>

      <H3>Pepper&apos;s figures</H3>
      <P>
        Every night, after 06:00 at the venue, Pepper works out its figures for this week and next from the
        venue&apos;s own sales: the same weekday over recent weeks, moved for the season as last year moved,
        and last year&apos;s same days grown by how this year runs against last; a holiday from what it took
        last year; then the covers booked so far against what is usual by now, and the weather forecast where
        the venue&apos;s history shows rain, heat or cold making a clear difference. Each figure is rounded to
        whole pounds and split across the channels as recent weeks were. A day the venue is closed is 0.
      </P>
      <P>
        The line above the grid says when the figures were made (<strong>overnight</strong>, or by whom) and
        how much Pepper had to go on: recent weeks, last year and growth (<strong>Full</strong> in a day&apos;s
        detail), part of them, such as no last year (<strong>Partial</strong>), or little history yet
        (<strong>Rough</strong>). A venue with no week of sales gets no
        figures. If the night&apos;s run failed it says so; your figures are never touched.{' '}
        <strong>Make Pepper&apos;s figures</strong> works them out again now, for this week or any of the next
        8. <strong>Take Pepper&apos;s figures</strong> copies them into your figures for every day not started,
        as totals or by channel, whichever the page shows: it saves nothing, so check them and tap Save.
      </P>
      <P>
        Pepper makes figures for the current week and the next 8 weeks only. On a week with none, the line above the
        grid says what is true for that week: the current week and next are made overnight; a week further on within
        the 8 is made overnight from the Monday before it, or now with Make Pepper&apos;s figures (someone
        without Use is told that someone with Use can); a week beyond the 8 gives the date from which it can be
        made; and a past week says Pepper made no figures for it. The day&apos;s detail, the review card and
        Pepper in the chat say the same, and only point to Make Pepper&apos;s figures where the button is.
      </P>

      <H3>A day&apos;s detail</H3>
      <P>
        Tap a day&apos;s name, or Pepper&apos;s figure, to see how Pepper got there: each step with what it
        added (the usual for the day, bookings, weather) and why, how sure it is, the split across channels,
        last year&apos;s day and what it took, the covers booked against usual and when Pepper read them, the
        weather, the day&apos;s Local info entries, your figure, and on a day gone the actual sales by channel
        with the figure ex VAT.
      </P>
      <P>
        The weather shows twice when both are known: <strong>Local info now</strong> (its latest forecast for
        the day, or what was recorded once the day is over) and <strong>When Pepper made its figures</strong>,
        the forecast Pepper read, which never changes. The Local info entries are the day&apos;s entries as they are now, the ones the
        day&apos;s mark stands for, each with its kind and whether it is a warning or worth knowing; an event,
        traffic or incident entry Pepper didn&apos;t read says <strong>Added after Pepper&apos;s figures were
        made</strong>, so the next figures will. The weather and the entries need Local info View.
      </P>

      <H3>Unusual days</H3>
      <P>
        Pepper leaves out of its history the days that would mislead it: holidays (they have their own step),
        days under an event, traffic or incident entry in Local info marked as a warning that lasts 3 days or
        fewer (a longer one, such as weeks of roadworks, is the new normal and stays in), and days that took far
        more or far less than the days around them (a private hire, a power cut). The weather never leaves a day
        out: Pepper&apos;s weather step deals with it, so mark a storm day yourself if it misled the figures. With{' '}
        <strong>Manage</strong>, open a day gone and tap <strong>Mark unusual</strong> (with a reason if you
        like) to leave it out too, <strong>Confirm ordinary</strong> on a day Pepper left out that was in fact
        ordinary, or <strong>Clear the mark</strong> (the Accuracy tab, below, lists the days Pepper set aside
        and the marks, with the same buttons). A holiday last year marked unusual is not used for this
        year&apos;s: the holiday is forecast as an ordinary day, and its detail says why. A mark changes
        Pepper&apos;s next run, not the figures on screen: tap Make Pepper&apos;s figures to see it now.
        Without Manage, the detail and the Accuracy tab say that someone with Manage can mark or confirm a day.
      </P>

      <H3>How accurate the forecasts were</H3>
      <P>
        The <strong>Accuracy</strong> tab sets each day&apos;s sales against the forecasts, over the last{' '}
        <strong>4</strong>, <strong>8</strong> or <strong>12 weeks</strong> up to yesterday (this week so far).
        It has three cards. <strong>Pepper at the day&apos;s start</strong>: each day against the figure Pepper
        had made before the day started. <strong>Your figures</strong>: each of yours as it stood when its day
        started; a weekly figure against its whole week, once all seven days are in. <strong>Head to
        head</strong>: only the figures you both had, yours against Pepper&apos;s as it stood when you last
        changed yours, so neither had something the other lacked (a figure typed before Pepper&apos;s first run
        has none).
      </P>
      <P>
        Each card has three measures. <strong>Off by 8% (about £95 a day)</strong>: the misses added up, high or
        low alike, against the sales added up, so a quiet Monday counts for less than a busy Saturday.{' '}
        <strong>4% high</strong> or <strong>6% low</strong>: whether the forecast tends to be over or under.{' '}
        <strong>Close on 5 days in 7</strong>: days within 10% or £20 of the actual, whichever is larger.
        Below them: <strong>By week</strong>, with a bar for each; <strong>By weekday</strong>;{' '}
        <strong>By channel</strong> (yours only where you typed figures by channel); <strong>The days missed
        most</strong>, the ten furthest out in pounds, each opening the day&apos;s detail with Pepper&apos;s
        steps as they were when the day started; <strong>Days still waiting</strong>, with why; and{' '}
        <strong>Unusual days</strong>: the days Pepper set aside as possibly unusual (Confirm ordinary or Mark
        unusual, with Manage) and the days marked.
      </P>
      <P>
        Left out: a day not yet final on every channel you see, a day marked unusual or set aside and not
        confirmed (and a weekly figure&apos;s whole week holding one), and a day the venue was closed (both
        figures and the sales 0). A day with no figure of yours is <strong>not entered</strong>, not a miss.
        Nothing is stored: a late Loyverse sync or a reopened check changes the record by itself. Someone who
        sees only some channels sees only those, so totals typed by someone who sees every channel are not
        compared for them.
      </P>

      <P>
        Where Pepper&apos;s judgement moved some of the days, a line under the cards gives{' '}
        <strong>Pepper without its judgement</strong>: how close the figures would have been without it, so you
        can see whether the notes helped. <strong>What I have been getting wrong</strong> is Pepper&apos;s own
        line from its latest weekly notes, read from the accuracy and the days it missed most.
      </P>

      <H3>Pepper&apos;s recent error</H3>
      <P>
        Pepper checks itself. Its last step on each day, <strong>Pepper&apos;s recent error</strong>, looks at
        the last 8 weeks&apos; ordinary days where Pepper had a figure before the day started, and how far those
        figures (before this step) were from what the days took: &quot;Pepper has been about 6% low here over 8
        weeks (40 days)&quot;. It needs at least 20 such days, corrects part of the gap (more the more days it
        has) and never more than 10% either way. Where it has been more than 10% off, the day says{' '}
        <strong>Pepper has been more than 10% off here: look at the steps</strong>. It is not used in a rough
        proposal.
      </P>

      <H3>Pepper&apos;s notes on the week</H3>
      <P>
        Every Thursday morning, after the night&apos;s figures, Pepper writes notes on next week for each venue
        with <strong>Pepper writes notes on each week</strong> on: a few sentences on the week, a note on the
        days that need one, and <strong>What the numbers can&apos;t know</strong>, such as a booking for 14 at
        one table that may be a private party, a festival next door, or online orders for last Monday not in
        yet. They show in the <strong>Pepper&apos;s notes</strong> card under the week and in a day&apos;s
        detail, with when they were written. Someone with Use who sees every channel can tap{' '}
        <strong>Ask Pepper</strong> (or <strong>Ask Pepper again</strong>) to have them written now, for this
        week and the next 8 weeks (the weeks Pepper makes figures for) while a day is still to come. Pepper
        is told when a day is next to a closed one, so it can say what the closure does to that day.
      </P>
      <P>
        If the notes weren&apos;t written (Pepper is switched off for your group, the month&apos;s AI allowance
        is used up, or the call failed), the card says why, on the week it was for, until notes for that
        week are written. Pepper&apos;s figures, the steps and the accuracy never depend on the notes: they all
        show without them.
      </P>

      <H3>Pepper&apos;s judgement</H3>
      <P>
        The notes may move a day&apos;s figure, but only for something the steps can&apos;t count: a Local
        info event, traffic or incident entry on that day, the venue closed the day before or after, a holiday
        with no last year to go on, or sales not in yet. Never for the weather, the bookings, last year or
        Pepper&apos;s own accuracy, which are steps already. Each move is a share of the day&apos;s figure, also
        one on a single channel, which puts those pounds on that channel. Each is at most 20% either way, a
        day&apos;s moves up add up to at most 20% and its moves down to at most 20%; each needs a reason and
        only touches days that haven&apos;t started. It shows as the
        step <strong>Pepper&apos;s judgement</strong> in the day&apos;s detail (&quot;+15%: Crowds from the
        Christmas market&quot;, with the entry it rests on), and in the notes card with the pounds it added or
        took off. Where the bookings step already moved the day the same way, the judgement is reduced so the
        two don&apos;t count the same crowd twice. Making Pepper&apos;s figures again keeps the latest
        notes&apos; judgement; new notes replace it. Someone who doesn&apos;t see every channel sees the
        judgement&apos;s share on the channels they see, but not its reason, which is written from every
        channel&apos;s sales.
      </P>

      <H3>Ask Pepper about your forecast</H3>
      <P>
        <strong>Ask Pepper about my forecast</strong> (under the notes, with Use) sends your figures as they
        are on screen, saved or not, for the days not started. Pepper lists the days where yours and its own
        differ by more than 10% and £50, or where yours repeat a habit (8 weeks of being high or low on that
        weekday), and says for each whether yours <strong>looks high</strong>, <strong>looks low</strong> or
        is <strong>fair</strong>, and why: last year, the bookings, the weather, local events, your record. The
        verdicts also show in a <strong>Pepper says</strong> row under the grid and in the day&apos;s detail.{' '}
        <strong>Use Pepper&apos;s figure</strong> on a day puts Pepper&apos;s figure in your draft; nothing is
        saved until you tap Save. Pepper never changes your figures itself. You may know things it
        doesn&apos;t (a private hire, a staff shortage, a promotion): it says so rather than insist. A review
        asked by someone who sees only some channels is on those channels only: the card, the Pepper says row
        and the day&apos;s detail say which. A figure that isn&apos;t whole pounds is marked red, and Pepper
        asks you to put it right before it looks. On a week Pepper has no figures for, the card says why, as
        the line above the grid does; without Use it says that someone with Use can ask.
      </P>

      <H3>What Pepper can and can&apos;t know</H3>
      <P>
        Pepper reads the sales, last year, the bookings, the weather, Local info, holidays and closures, and how
        close it and you have been. It can&apos;t know what isn&apos;t written down: a private hire not booked
        as one, a promotion, a staff shortage, a road closure nobody added to Local info. Add those to Local
        info and the next notes can use them. Pepper&apos;s words are its reading of the figures; the figures
        themselves are arithmetic and the steps show how each was made.
      </P>

      <H3>Pepper in the chat</H3>
      <P>
        Ask Pepper in the chat for a venue&apos;s sales by channel, the week&apos;s forecast (&quot;how does next
        week look at King Street?&quot;), how accurate the forecasts have been, or to look at your figures.
        &quot;Propose next week&apos;s forecast&quot; gives Pepper&apos;s figures and, once you confirm the card,
        saves them as yours (the card has Undo while nobody has saved the week since). With Use it can also save
        figures you agree with it. It sees only the channels you can see, and it doesn&apos;t make Pepper&apos;s
        figures or notes: the nightly job and this page do. As on the page, a day still waiting with nothing
        counted is waiting, never £0; venues that sell in different currencies are given venue by venue with
        no total of both; it talks about your figures only on days that haven&apos;t started; and taking
        Pepper&apos;s figures by part of the day fills the Rest of the day too, so the parts add up to
        Pepper&apos;s figure. Asked for sales by channel, it says on days to come whose forecast it is (the
        manager&apos;s or Pepper&apos;s) and which venues have none; for one venue, on past days the
        manager&apos;s and Pepper&apos;s figures with how far each was off, and a week forecast as a whole
        once. Asked to take Pepper&apos;s figures for a week Pepper doesn&apos;t make, it says why, and for a
        week too far ahead from which date it can be made.
      </P>

      <H3>A total or by channel</H3>
      <P>
        You can type one total for a day (<strong>Total</strong>, the default) or one figure for each channel
        (<strong>By channel</strong>: Till, Online orders, Kiosk and so on). A day holds one or the other: typing
        channel figures for a day that had a total replaces the total when you save, and the other way round. A
        day you don&apos;t touch keeps what it has. The page remembers which you picked for each week while you
        use it.
      </P>
      <P>
        Someone who can&apos;t see every channel of the venue (for example a role that sees Online orders but
        not Till reports) forecasts only the channels they can see, by channel, and their totals add up only
        those. Pepper&apos;s figures show them only those channels too, and a day&apos;s detail gives them the
        steps without the pounds (the steps are worked out on the whole day). Figures for the channels they can&apos;t see stay as they are when they save, and a day where
        someone who sees everything typed a total shows <strong>Kept</strong>: only such a person can change it.
      </P>

      <H3>Levels and parts of the day</H3>
      <P>
        On the <strong>Settings</strong> tab each venue picks its <strong>Level</strong>: <strong>Daily</strong>{' '}
        (one figure a day), <strong>Per part of the day</strong> (one figure for each part of each day) or{' '}
        <strong>Weekly</strong> (one figure for the week, in the Week column). A new level applies to weeks with
        no figures yet; a week already forecast keeps the level it was forecast at, and says so.
      </P>
      <P>
        <strong>Parts of the day</strong> are named times, such as Lunch 11:00 to 16:00 and Dinner 16:00 to
        23:00 (what a venue starts with when it first picks Per part of the day). Times are on the hour or half
        hour, parts can&apos;t overlap, and a part may run past midnight (22:00 to 02:00). Hours in no part are
        the <strong>Rest of the day</strong>. Drag the grip to put them in order, and tap Save under the list. A
        part that already has figures keeps them: deleting it, or changing its times, keeps the old part for the
        weeks that used it and makes a new one. A rename is just a rename. Pepper splits its figures by the
        parts the venue has when it makes them: with no parts yet, Take Pepper&apos;s figures at Per part of the
        day says to add them on Settings (with Manage), and Pepper&apos;s next figures are split by them.
      </P>

      <H3>Deliveroo and Just Eat orders in the sales</H3>
      <P>
        Where these orders come in by themselves (see Cash-up), they count as <strong>Delivery apps</strong> in the actual sales, by
        the time they were placed, once Cash-up settings, Deliveroo and Just Eat say that no till rings them up. A day whose
        report hasn&apos;t come in says so and isn&apos;t taken as a day with no sales. With <strong>Count Delivery apps from
        Cash-up</strong> on, the figures are read from Cash-up instead, never from both.
      </P>
      <H3>Delivery apps and the other settings</H3>
      <P>
        <strong>Count Delivery apps from Cash-up</strong> adds the venue&apos;s delivery income typed into
        Cash-up (Deliveroo, Uber Eats and the like, the income sources of the Delivery type that are on and
        counted as sales) as a channel, <strong>Delivery apps</strong>, in the actual sales, last year and the
        Local info calendar. The settings card lists the sources it would count. Leave it off if these orders
        are also rung into the till, or they count twice. A day&apos;s delivery figure is final once the
        day&apos;s cash-up has it or is submitted, or a week after the day.
      </P>
      <P>
        <strong>Pepper writes notes on each week</strong> switches the weekly notes (below) on or off for the
        venue; Pepper&apos;s figures don&apos;t need it. <strong>Use for every venue</strong> gives the other venues this venue&apos;s level, parts of
        the day and switches (it asks first). Each section has its own Save.
      </P>

      <H3>On the Local info calendar</H3>
      <P>
        If you may see the forecast, the days to come on the Local info calendar show the forecast in grey
        italics: the manager&apos;s figure where one was entered (a day forecast by parts shows its parts added
        up), else Pepper&apos;s, with Pepper&apos;s small sparkle before it (on the narrowest calendar the
        spoken words say whose instead). Pepper makes figures each night for the current week and next, and for any
        week someone made them for, so further days show only the manager&apos;s. A venue that forecasts by
        the week shows Pepper&apos;s daily figures. With <strong>Every venue</strong>, a <strong>+</strong>{' '}
        after the figure means at least this: some venue has no figure in it, because it has no forecast for
        the day, forecasts the week as a whole, or has a total you don&apos;t see all of. The day&apos;s window
        says whose the figure is, lists each venue as the manager&apos;s or Pepper&apos;s, and each venue
        without a figure with why (<strong>No forecast for this day yet</strong>, <strong>Forecast for the
        whole week: below</strong>, or the manager&apos;s total of every channel, which you don&apos;t all see),
        says <strong>Closed</strong> where Pepper&apos;s figures have the venue closed, and links to this page.
      </P>
      <P>
        On a past day (and today) the window has a <strong>Forecast</strong> part beside the sales:{' '}
        <strong>Yours</strong>, the manager&apos;s figure, and <strong>Pepper</strong>, Pepper&apos;s figure
        as it stood when the day started (the same as the Accuracy tab), each with how far it was off once the
        day&apos;s figures are final, in the Accuracy tab&apos;s words (<strong>9% high</strong>,{' '}
        <strong>3% low</strong>). A day with no per cent says why: it is marked unusual, Pepper&apos;s check
        set it aside as possibly unusual (someone with Manage confirms or marks it on the Accuracy tab), its figures aren&apos;t
        final yet, or it had no sales. A past day with no sales but a forecast above 0 now shows £0, so the
        miss is seen. With Every venue each venue&apos;s line adds its Yours and Pepper.
      </P>
      <P>
        A week forecast as a whole (the Weekly level) has a week block in the window of each of its days,
        also a day to come Pepper has no figure for (its cell stays blank):
        the manager&apos;s figure for the week, Pepper&apos;s (its seven days added up) and, once the week is
        over and final, the actual with how far each was off. A week holding a day left out of the accuracy
        gives no per cent for the manager&apos;s week; Pepper&apos;s covers its other days.
      </P>
      <P>
        The Week tab&apos;s Pepper row always shows Pepper&apos;s latest figures, while the calendar&apos;s
        past days show Pepper&apos;s as it stood when the day started, so on a day that has started the two
        can differ.
      </P>

      <H3>Who sees what</H3>
      <P>
        The <strong>Sales forecast</strong> permission (Roles and access): <strong>View</strong> reads the page,
        Pepper&apos;s figures and the accuracy, <strong>Use</strong> types and saves the week, makes and takes Pepper&apos;s
        figures and asks Pepper for notes or a review, <strong>Manage</strong> changes the settings and parts and marks days unusual or ordinary. The
        covers booked show as numbers only to people who may view Bookings.
        Owners and admins have Manage, operators Use, viewers none. Because every figure is sales, the page also
        needs view of Till reports, Online orders or Cash-up: it shows the channels those allow. The weekly
        notes are written from every channel&apos;s takings, so only someone who sees every channel of the
        venue reads them or asks for them; others see when they were written. A review is read by people who
        see at least the channels of the person who asked. The Local info weather and entries on this page
        (under each day&apos;s name and in a day&apos;s detail) need <strong>Local info</strong> View, as the
        Local info calendar does, and Pepper&apos;s review is given the Local info entries Pepper read only
        when the person asking has Local info View. A total the manager typed for the whole day shows only to
        people who see every channel; on the Local info calendar others see Pepper&apos;s figure for their
        channels instead, and on a day Pepper has no figure for, the window says the manager&apos;s total is
        there without showing it. Figures the manager typed by channel show for the channels you see.
      </P>
      <InfoBox type="info">
        While Macaroonie is being tested the actual, last year&apos;s figures and the accuracy include the
        till&apos;s test sales.
      </InfoBox>
    </section>
  )
}
