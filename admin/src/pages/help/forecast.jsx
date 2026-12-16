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

      <H3>A day&apos;s detail</H3>
      <P>
        Tap a day&apos;s name, or Pepper&apos;s figure, to see how Pepper got there: each step with what it
        added (the usual for the day, bookings, weather) and why, how sure it is, the split across channels,
        last year&apos;s day and what it took, the covers booked against usual, the weather, the day&apos;s
        Local info entries, your figure, and on a day gone the actual sales by channel with the figure ex VAT.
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
        ordinary, or <strong>Clear the mark</strong>. A holiday last year marked unusual is not used for this
        year&apos;s: the holiday is forecast as an ordinary day, and its detail says why. A mark changes
        Pepper&apos;s next run, not the figures on screen: tap Make Pepper&apos;s figures to see it now.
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
        weeks that used it and makes a new one. A rename is just a rename.
      </P>

      <H3>Delivery apps and the other settings</H3>
      <P>
        <strong>Count Delivery apps from Cash Recon</strong> adds the venue&apos;s delivery income typed into
        Cash Recon (Deliveroo, Uber Eats and the like, the income sources of the Delivery type that are on and
        counted as sales) as a channel, <strong>Delivery apps</strong>, in the actual sales, last year and the
        Local info calendar. The settings card lists the sources it would count. Leave it off if these orders
        are also rung into the till, or they count twice. A day&apos;s delivery figure is final once the
        day&apos;s Cash Recon has it or is submitted, or a week after the day.
      </P>
      <P>
        <strong>Pepper writes notes on each week</strong> is kept for Pepper&apos;s notes on the week, which
        come in a later step. <strong>Use for every venue</strong> gives the other venues this venue&apos;s level, parts of
        the day and switches (it asks first). Each section has its own Save.
      </P>

      <H3>On the Local info calendar</H3>
      <P>
        If you may see the forecast, the days to come on the Local info calendar show the manager&apos;s figure
        for the day, in grey italics, and the day&apos;s window shows it under <strong>Forecast</strong> with a
        link to this page. A day forecast by parts shows its parts added up; a weekly figure has no day, so it
        doesn&apos;t show there.
      </P>

      <H3>Who sees what</H3>
      <P>
        The <strong>Sales forecast</strong> permission (Team, Access): <strong>View</strong> reads the page and
        Pepper&apos;s figures, <strong>Use</strong> types and saves the week and makes and takes Pepper&apos;s
        figures, <strong>Manage</strong> changes the settings and parts and marks days unusual or ordinary. The
        covers booked show as numbers only to people who may view Bookings.
        Owners and admins have Manage, operators Use, viewers none. Because every figure is sales, the page also
        needs view of Till reports, Online orders or Cash Recon: it shows the channels those allow.
      </P>
      <InfoBox type="info">
        How accurate each forecast turned out, and Pepper&apos;s notes on the week, come in the next steps. While Macaroonie is being tested the actual and last year&apos;s figures include the till&apos;s
        test sales.
      </InfoBox>
    </section>
  )
}
