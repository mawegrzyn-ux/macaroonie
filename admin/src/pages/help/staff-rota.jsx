// src/pages/help/staff-rota.jsx
// The Help page's "Staff & Rota" section. Help.jsx gathers every file in this
// folder (except parts.jsx) and shows them by order, then id.
import { H2, H3, P, InfoBox, DataTable } from './parts.jsx'

export const id = 'staff-rota'
export const label = 'Staff & Rota'
export const order = 230

export function Section() {
  return (
    <section id="staff-rota" data-help="">
      <H2>Staff &amp; Rota</H2>
      <P>
        The <strong>Staff</strong> section of the sidebar holds your staff list, job roles, the
        weekly rota, rota setup and the Rota dashboard. Roles, shifts and the rota settings are
        shared by every venue in your company; staff and the rota itself are per venue.
      </P>
      <H3>Roles</H3>
      <P>
        Staff, then <strong>Roles</strong>. Add each job title (Manager, Chef, Waiter, Pot wash)
        with a <strong>tip points multiplier</strong>: 1.0 is a standard share, 1.1 gets 10% more
        points for the same shift. Drag to reorder. A new multiplier applies from a week you pick
        (<strong>The multiplier applies from</strong>; see Changing a rule from a week below), so
        earlier weeks keep the points they had; the name and Active apply to every week. A role
        someone has, or had in an earlier week, can&apos;t be deleted: switch Active off to take it out
        of the list offered when editing staff. Only a role nobody has ever had can be deleted.
      </P>
      <H3>Staff</H3>
      <P>
        Pick the venue, then tap <strong>Add staff</strong> or tap a person to edit their name,
        role and pay. Pay options:
      </P>
      <DataTable
        head={['Pay type', 'How it is worked out']}
        rows={[
          ['Hourly', 'Hours worked times their hourly rate. You can set a different hourly rate per shift (for example more for Dinner); hours outside any shift use the default rate.'],
          ['Fixed per week', 'Their amount, once, for any week they work at all.'],
          ['Fixed per day', 'Their amount for each day they work, however many shifts that day.'],
          ['Fixed per shift', 'An amount per shift worked, with an optional different amount per shift (for example Lunch £40, Dinner £60).'],
        ]}
      />
      <P>
        <strong>Paid by</strong> sets how each person gets their pay: <strong>Cash in hand</strong>,{' '}
        <strong>Bank transfer</strong>, or <strong>Split</strong>. With Split you enter the amount that
        goes by bank transfer each week (for example £200) and the rest is cash in hand; a week that
        pays less than that amount goes all to the bank. The rota pay and the wages list use this to
        show the bank and cash parts.
      </P>
      <P>
        <strong>Role and pay from a week.</strong> A person&apos;s role, pay type, fixed pay basis,
        rate, per-shift rates and Paid by (with the bank transfer amount) apply from a week. When you
        change any of them the editor shows <strong>Role and pay apply from</strong> (This week, Last
        week or Pick a week) and the Save button names the week, for example{' '}
        <strong>Save from 7 Dec</strong>. Weeks before it keep the role and pay they had, on the Rota
        page, in Fill Cash Recon wages and in reports. Their name and Active apply to every week.
        The record&apos;s <strong>Role and pay changes</strong> list shows each change made from a week,
        newest first, with <strong>Remove</strong>: the weeks it covered go back to what they had
        before it (role or pay you were changing but hadn&apos;t saved goes back to how it is now).
        Pepper&apos;s Change a staff member works the same way: it starts this week unless you name an
        earlier one, and its card says what earlier weeks keep and how many weeks already on the
        rota change.
      </P>
      <P>
        Someone who already has wages, rota history, tips (a tip move, a manual share or a tip pot
        paid to them) or a pay adjustment in any week is made inactive rather than deleted, so past
        weeks keep their figures, everyone else&apos;s tips included.
      </P>
      <P>
        <strong>Leaving.</strong> When someone resigns or is let go, open them and use{' '}
        <strong>Set a leaving date</strong>: pick their last working day and, if you like, a reason.
        From the day after, they are not on the rota: later weeks don't show them, and in the week
        they leave their remaining days show as LEFT. Earlier weeks still show them with their
        shifts, pay and tips. If they were already on the rota after that day, the app says how many
        entries that is before taking them off; tap <strong>Yes, set leaving date</strong> to go
        ahead. After their last day they move to the <strong>Left</strong> group at the bottom of the
        Staff list, they aren't offered for new wage weeks or the wages Add person list, and they
        can no longer sign in on the till. <strong>Clear leaving date</strong> puts them back on the
        rota (entries taken off earlier are not put back). Use this rather than turning Active off,
        which hides someone from every week, past ones included.
      </P>
      <P>
        <strong>Off the rota.</strong> For a stretch when someone can't be rostered (long leave, a
        season back home, a suspension), use <strong>Add a period off the rota</strong> with a from
        and to date (both days included, up to two years) and an optional reason. Those days show as
        AWAY on the rota and can't be tapped; a week entirely inside the period lists them under the
        grid in <strong>Off the rota all week</strong> instead of a row. Their rota entries inside the
        period are taken off when you add it (again, the app says how many first). A person's periods
        can't overlap. The bin next to a period removes it (entries it took off are not put back).
        Paid holiday still goes on the rota as PTO, so it is paid: a period off the rota is unpaid
        unless you add a pay adjustment.
      </P>
      <P>
        The Staff list shows <strong>Last day</strong>, <strong>Off rota until</strong> and{' '}
        <strong>Off rota from</strong> badges, so you can see at a glance who is leaving or away.
        Leaving dates and periods save straight away with their own buttons; they don't need the
        editor's Save.
      </P>
      <H3>Rota setup</H3>
      <P>
        Rota, then <strong>Rota setup</strong>. Choose how the rota is entered:
        <strong> Day parts</strong> (each day split into your shifts, and each person is ON or OFF
        for a shift) or <strong>Hours</strong> (start and end times, at 15 minute, 30 minute or 1
        hour steps). Then add your <strong>day parts / shifts</strong>, for example Lunch 11:30 to
        15:00 and Dinner 18:00 to 23:00, each with its <strong>tip points</strong> (for example
        Lunch 0.5, Dinner 1). A shift that ends at or before its start runs past midnight.
        Shifts are used in both modes: in Hours mode they decide per-shift rates and tip points
        for the hours that fall inside them. Schedule by, Time precision and the closed days
        switches are in the <strong>Rota settings</strong> card and apply to every week.
      </P>
      <P>
        <strong>Shifts by week.</strong> A shift&apos;s tip points, start and end times and{' '}
        <strong>On the rota</strong> switch apply from a week (<strong>Points, times and On apply
        from</strong> in the shift&apos;s editor); its name applies to every week. A new shift is on the
        rota from the week you pick (<strong>On the rota from</strong>): earlier weeks don&apos;t have it,
        so it can&apos;t be ticked there and hours there don&apos;t earn its points or rate. Switching a
        shift off takes it off the rota from the week you pick: from then the grid doesn&apos;t offer it,
        new ticks of it are refused, Copy from week leaves it out, and hourly periods stop earning
        its points and per-shift rate. Earlier weeks keep it, and ticks of it already on the rota
        keep their pay and points. The bin asks <strong>Switch off from</strong> which week: a shift
        already used on a rota is switched off from then rather than deleted (on a rota by hours,
        every shift counts as used once anyone has hours), and only a shift never used is deleted.
      </P>
      <P>
        <strong>Tip rounding</strong> (its own card in Rota setup): leave blank to share tips to the
        penny, or enter an amount (for example 0.50 for the nearest 50p, 1 for the nearest pound, 5
        for the nearest £5; quick buttons are provided). Choose <strong>Nearest</strong>,{' '}
        <strong>Always up</strong> or <strong>Always down</strong>. Rounding can make the shares add up
        to slightly more or less than the pot; the Tips table says by how much, and shows each
        person's exact share under the rounded one. Always down never pays out more than the pot.
        Rounding applies from a week: after a change, pick <strong>Applies from</strong> and tap{' '}
        <strong>Save from</strong> that week; weeks before it keep the rounding they were shared
        with. Once it has changed from a week, the card&apos;s heading says since when and what it was
        before, for example &quot;Since w/c 7 Dec 2026: no rounding (before: £0.50)&quot;.
      </P>
      <P>
        <strong>Closed days</strong> (also in Rota setup): two separate switches, <strong>Hide closed
        days on the rota</strong> (the Rota page grid) and <strong>Hide closed days on printouts and
        images</strong> (Print / PDF and Save image). Closed days come from each venue's booking
        schedule (the weekly schedule, date overrides and exceptions), the same days Cash Recon treats
        as closed. A closed day with someone rostered on it is always shown, marked "Closed", so nobody
        disappears from the rota. A venue with no weekly schedule set up never hides any days.
      </P>
      <H3>Changing a rule from a week</H3>
      <P>
        Tip and pay rules change from a week, so weeks already on the rota keep the rules they were
        worked out with: turning tip rounding off this week leaves last month&apos;s tip shares exactly
        as they were. Each week&apos;s hours and pay, tips, Fill Cash Recon wages, the Rota dashboard,
        Pepper and reports all use the rules of that week.
      </P>
      <DataTable
        head={['Where', 'Changes from a week', 'Applies to every week']}
        rows={[
          ['Rota setup: Tip rounding', 'The amount and the direction.', 'Nothing.'],
          ['Rota setup: Shifts', 'Tip points, start and end times, and whether the shift is on the rota.', 'Name and order.'],
          ['Rota setup: Rota settings', 'Nothing.', 'Schedule by, time precision and the closed days switches.'],
          ['Rota setup: Tip pots', 'How the pot is shared, its fees, Paid in, Paid to, whether it is on, and which sources feed it.', 'Name, order and the manual lines (their amounts are entered week by week anyway).'],
          ['Staff: Roles', 'The tip points multiplier.', 'Name, Active and order.'],
          ['Staff: a person', 'Role, pay type, fixed pay basis, rate, per-shift rates, Paid by and the bank transfer amount.', 'Name, Active, your own fields, and leaving dates and periods off the rota (they have dates of their own).'],
        ]}
      />
      <P>
        When you change one of these, the editor shows <strong>Applies from</strong> with three
        choices: <strong>This week</strong> (the one picked to start with, for example This week (w/c 7
        Dec 2026)), <strong>Last week</strong>, and <strong>Pick a week</strong>, which takes any earlier
        day and uses the week (Monday to Sunday) it falls in. A later week can&apos;t be picked: make a
        change for the future in its own week. <strong>Save from 7 Dec</strong> saves it from the week
        picked: that week and every week after it take the new rule, weeks before it keep theirs.
        Only what you changed is saved from that week; everything else in the record stays as it was
        in every week.
      </P>
      <P>
        Saving from an earlier week asks first when it reaches weeks already on the rota. The amber
        box says how many weeks at which venues change and that the tips they carry into later weeks
        change too; that wages already filled into Cash Recon for those weeks stay as they are until
        you tap Fill Cash Recon wages again on the Rota page for each week; and that tip moves and
        +/− taps already made in those weeks may now be cut to 0 (they were checked against the old
        amounts). It also names any change of the same rule made from a later week, which this one
        replaces. Tap <strong>Yes, change from</strong> the week to go ahead, or{' '}
        <strong>Cancel</strong>; changing anything in the form cancels the box too.{' '}
        <strong>Save for every week</strong> changes every week, weeks already paid included, and
        always asks first (<strong>Yes, change every week</strong>). When nothing at all is on the
        rota before the week picked (a new group, or a new person&apos;s first weeks), the change applies
        to every week, and the note after saving says so.
      </P>
      <P>
        <strong>Rule changes.</strong> The Rule changes card at the end of Rota setup lists every
        change of tip rounding, shifts, role multipliers and tip pots made from a week, newest first:
        the week it starts from and what changed (for example &quot;From w/c 7 Dec 2026 · Tip
        rounding: £0.50 → no rounding&quot;), when and by whom. <strong>Remove</strong> (then{' '}
        <strong>Yes, remove</strong>) undoes one change: the weeks it covered go back to the rule
        they had before it, up to the next change of the same rule if there is one. A person&apos;s role
        and pay changes are listed in their record on the Staff page, with Remove too. With View
        access on Staff you see the lists without Remove. On the Rota page, a line under the Hours
        and pay and Tips tables says when a week was worked out with a rule changed from a week.
      </P>
      <P>
        <strong>Making the rule you have now start earlier.</strong> A save only stores what differs
        from this week&apos;s rule (Applies from shows only once something does), so the value you
        already have can&apos;t be saved again from an earlier week. Instead, remove the later change in Rule changes (or in the
        person&apos;s Role and pay changes), so this week goes back to the rule before it, then make the
        change again from the week you meant. If there is no change to remove, because the rule was
        changed before rules were kept by week (9 Dec 2026), first set the old rule with Save for
        every week, then make the change again from the week you meant.
      </P>
      <InfoBox type="tip">
        Example: tips were rounded to the nearest 50p, and turning rounding off before rules were kept
        by week re-shared past weeks&apos; tips to the penny. To put the 50p back on the weeks before:
        in Tip rounding tap <strong>£0.50</strong> with <strong>Nearest</strong>, tap{' '}
        <strong>Save for every week</strong> and then <strong>Yes, change every week</strong>. Then tap{' '}
        <strong>No rounding</strong>, under Applies from pick the week rounding was meant to stop
        (or keep This week), and tap <strong>Save from</strong> that week (and Yes, change from it if
        asked). Weeks before it are shared to the nearest 50p again; that week and later ones to the
        penny.
      </InfoBox>
      <H3>The rota</H3>
      <P>
        <strong>Rota</strong> shows names down the side and the days of the week across the top.
        Pick the venue and use the arrows to change week.
      </P>
      <DataTable
        head={['Mode', 'How to enter it']}
        rows={[
          ['Day parts', 'Each day has a column per shift. Tap a cell to switch the person ON or OFF for that shift. The bottom row counts who is on each shift.'],
          ['Hours', 'Tap a person\'s day to open their times. Add as many periods as fit without overlapping (for example 11:00 to 15:00 and 18:00 to 23:00), or tap a shift name to add its times in one go. Each period has a box to mark it as working or a kind of time off. Clear day takes them off that day.'],
        ]}
      />
      <P>
        <strong>Sickness and time off.</strong> Next to each name is a small square button showing
        what a tap puts in for that person: <strong>ON</strong> to start with. Tap it to pick
        ON / OFF, SICK / OFF, PTO / OFF, UTO / OFF or ABS / OFF. Tapping that person's cells then
        flicks between OFF and the option you picked, so to mark someone sick for the week, pick
        SICK / OFF and tap their shifts (a cell that was ON changes straight to SICK). Pick ON / OFF
        again to go back to rostering. The button is per person and is remembered while you move
        between weeks.
      </P>
      <DataTable
        head={['Code', 'Means', 'Pay and tips']}
        rows={[
          ['ON', 'Working', 'Hours, pay and tip points.'],
          ['SICK', 'Off sick', 'Unpaid on the rota, no tip points. Use a pay override for sick pay.'],
          ['PTO', 'Paid time off (holiday)', 'Paid as if they worked the shift; not counted as hours worked and no tip points.'],
          ['UTO', 'Unpaid time off', 'Unpaid, no tip points.'],
          ['ABS', 'Absent (did not turn up)', 'Unpaid, no tip points.'],
        ]}
      />
      <P>
        The Week column and the bottom row count only people working. Time off shows on the
        printout and image in the same colour as on the grid, and the Rota dashboard's who's-on list shows who is
        off that day. <strong>Copy from week</strong> copies only worked shifts, not time off.
      </P>
      <P>
        Nothing is saved until you tap <strong>Save rota</strong>; <strong>Discard changes</strong>{' '}
        throws them away. <strong>Clear rota</strong> (next to Save) empties the whole week after
        you confirm; it is an unsaved change too, so tap Save to keep it or Discard to undo it. Unsaved changes are kept if you look at another week and come back.
        <strong> Copy from week</strong> replaces this week with one of the last 8 weeks (it asks
        first if this week already has entries). If you switch mode in Rota setup, entries made
        in the old mode still count for pay and are listed in a notice until you save that week.
      </P>
      <P>
        <strong>Shifts by week.</strong> Each week shows the shifts on the rota that week, with their
        times as they were then: a shift added from a later week isn&apos;t offered in earlier weeks, and
        one switched off isn&apos;t offered from that week on (it still shows where someone was already
        ticked on it). Saving a new tick of a shift that isn&apos;t on the rota that week is refused with
        the week it starts or stops, for example &quot;Lunch is off the rota from w/c 7 Dec 2026 (Rota
        setup)&quot;; ticks already saved stay and are paid. Copy from week leaves such ticks out and
        counts them as skipped.
      </P>
      <P>
        <strong>Taking someone off a week.</strong> Everyone active on the Staff page has a row.
        If someone isn't working a week at all (on holiday, not needed, about to leave), tap the
        person-with-a-minus button next to their name and then <strong>Take off</strong>. Their
        row goes, any shifts or time off they had that week are cleared, and they are listed
        under the grid in <strong>Off this week's rota</strong>. Tap their name there
        (<strong>Put back</strong>) to bring them back. Like everything else on the grid, it is
        only kept when you tap Save rota (Discard undoes it). It is for that week only: next week
        they are on the rota again. Someone taken off doesn't show on the printout or image, or
        in hours and pay and tips, unless they have money that week (a pay adjustment, wages
        owed from last week, a tip move or a tip pot paid to them). Copy from week leaves them
        off. For paid holiday, keep them on and mark their days PTO instead, so they are paid.
      </P>
      <P>
        <strong>Leavers and people away.</strong> Days after someone's leaving date show as LEFT,
        and days in a period off the rota show as AWAY, both hatched; they can't be tapped, and the
        name has a line saying why (for example "Last day Wed 4 Nov"). Someone away the whole week is
        listed under the grid in <strong>Off the rota all week</strong>; someone who left before the
        week doesn't show at all. Both are set on the Staff page, not here. Copy from week skips
        shifts that would land on those days, and the printout and image show the same hatched LEFT
        and AWAY tiles.
      </P>
      <P>
        <strong>Print / PDF</strong> opens your device's print dialog with the week on an A4
        landscape page that looks like the rota grid: names down the side, days across with the
        shifts under each day, and the same green ON, grey OFF and coloured time off tiles (by
        hours: each day's times in the same tinted boxes). It leaves out what is only for the
        screen: the roles under the names, the take-off and tap mode buttons, each person's hours
        and the On shift row. A line under the sheet gives the shift times. Pick a printer, or
        "Save as PDF" to keep a copy. <strong>Save image</strong> saves the same sheet as a JPG
        picture (on a tablet or phone it is <strong>Share image</strong>, which opens the share
        sheet so you can send it straight to a staff group chat). Both print exactly what is on screen; if you
        have unsaved changes the sheet is marked "DRAFT, not saved". The buttons are also on the
        Rota grid dashboard widget, and anyone who can view the rota can use them.
      </P>
      <H3>Hours and pay</H3>
      <P>
        Below the rota (for anyone with rota pay access) each rostered person's hours and pay
        for the week (hours worked, with any time off listed under them). <strong>Rota pay</strong> is
        what the rota works out; tap it to override it for this week (<strong>Use calculated</strong>{' '}
        goes back). <strong>Adjustments</strong> opens that person's pay for the week, where you can add:
      </P>
      <DataTable
        head={['Adjustment', 'What it does']}
        rows={[
          ['Extra pay', 'Added to this week\'s pay (a bonus, extra hours, a covered shift). Add a note to say why.'],
          ['Deduction', 'Taken off this week\'s pay. If deductions are more than the pay, pay stops at £0.00 and the table shows how much was short; the rest isn\'t carried over.'],
          ['Cash advance', 'Money handed over now, from the till: added to this week\'s pay (so it goes into this week\'s wages and the till count), and taken off next week\'s pay automatically as Advance repaid. Removing the advance removes the repayment too; change the repayment next week if it\'s paid back differently.'],
          ['Owed from last week', 'Not added by hand: when last week\'s Cash Recon wages paid someone less than their total in cash, the rest is added here. Paying it in last week\'s wages removes it.'],
        ]}
      />
      <P>
        Tap any adjustment to change its amount or note, or the bin to remove it (it asks first).{' '}
        <strong>Total pay</strong> is rota pay plus adjustments. <strong>Fill Cash Recon wages</strong>{' '}
        writes everyone's total pay into that week's Cash Recon wages, with a note listing any
        adjustments: existing rows are updated (someone already paid in full stays paid at the new
        amount), missing people are added, and other rows are left alone. Each row also gets its
        bank transfer part from the person's Paid by setting.
      </P>
      <P>
        When anyone that week is paid partly or fully by bank transfer, the table adds{' '}
        <strong>Bank</strong> and <strong>Cash</strong> columns: how much of each total goes by bank
        transfer and how much is cash in hand.
      </P>
      <P>
        Each week is worked out with the role and pay each person had that week and the shifts and
        tip rules of that week (Changing a rule from a week, above). A pay rise from this week leaves
        last week&apos;s pay as it was, and Fill Cash Recon wages on an earlier week writes that
        week&apos;s pay. A change made from an earlier week changes those weeks here straight away, but
        wages already filled into Cash Recon stay as they are until you fill them again. When a
        Rota setup rule changed from a week, a line under the table says from when (&quot;Worked out
        with the rules in force that week&quot;). Starting a wage week by hand in Cash Recon fills in each
        person&apos;s pay as it is set this week, so for an earlier week use Fill Cash Recon wages here.
      </P>
      <H3>Tip pots</H3>
      <P>
        Set up in Rota setup, then <strong>Tip pots</strong>. A pot has a name and collects money
        from two places: the Cash Recon <strong>service charge and tips sources</strong> you tick
        for it (a source can only be in one pot in any week; sources are listed by venue), and any{' '}
        <strong>manual lines</strong> you add (for example a cash tips jar that is not in Cash
        Recon). Each pot is shared one of three ways:
      </P>
      <DataTable
        head={['Sharing', 'What happens']}
        rows={[
          ['By points', 'Each shift worked earns its tip points, times the person\'s role multiplier (Hours mode counts part of a shift in proportion). The pot is split by each person\'s share of all the points. Tip rounding in Rota setup applies here.'],
          ['Manual', 'Payroll enters each person\'s amount every week (Share amounts on the pot). Split evenly fills in equal amounts for everyone on the rota. The pot shows how much is still to share.'],
          ['Kept by house', 'Counted as tips in, but not shared with staff.'],
        ]}
      />
      <P>
        <strong>Pots by week.</strong> How a pot is shared, its fees, Paid in, Paid to, whether it is
        on, and which sources feed it apply from a week: the pot&apos;s editor shows{' '}
        <strong>Sharing, payout, fees, On and sources apply from</strong> once one of them changes.
        Ticking a source that fed another pot moves it to this pot from the week you pick; earlier
        weeks keep the pot each source fed then (a week&apos;s card counts that week&apos;s service charge
        in the pot it fed that week). The name applies to every week. A new pot starts from the week
        you pick (<strong>Pot starts from</strong>). A pot shared by hand in a week can still have its
        amounts corrected for that week after it has changed to points. The bin asks{' '}
        <strong>Switch off from</strong> which week: a pot that has held money, or has a source, is
        switched off from then and its sources stop feeding it, while earlier weeks keep it and their
        amounts; only a pot never used is deleted.
      </P>
      <H3>Paying a pot out: cash or bank, shares or specific people</H3>
      <P>
        In the pot's settings, <strong>Paid in</strong> says whether the pot is paid in{' '}
        <strong>Cash</strong> or by <strong>Bank transfer</strong>, and <strong>Paid to</strong>{' '}
        says who receives it:
      </P>
      <DataTable
        head={['Paid to', 'What happens']}
        rows={[
          ['Each person\'s share', 'Everyone is paid their own share of the pot, in cash or by bank as set.'],
          ['Specific people', 'The whole pot goes to the people you pick on the Rota page (tap Change on the pot\'s card), split equally between them. Their pick is kept for the following weeks until you change it, and older weeks keep what they had. Until someone is picked the pot is paid as shares.'],
        ]}
      />
      <P>
        Everyone still gets their share overall. When a pot goes to specific people, the people it
        was paid to get less of the other tips and everyone else gets more, in cash (or by bank when
        no pot is paid in cash). Example: £200 cash tips and £40 card tips shared equally between 6
        people is £40 each. With the card tips paid by bank to Cara, Cara gets £40 by bank transfer
        and nothing in cash, and the other five get £40 cash each: £200 cash and £40 by bank in all.
      </P>
      <P>
        The table under the pots then shows a <strong>Bank</strong> and a <strong>Cash</strong>{' '}
        column for each person, and a <strong>Pay out</strong> line with the totals. Tip moves and
        +/− nudges are paid the same way as the adjustment. If a pot paid to someone is bigger than
        their share of everything, their cash shows <strong>hands on £x</strong>: they pass that
        much to the others, and the Pay out line says how much in total.
      </P>
      <P>
        A pot can also have <strong>fees and surcharges</strong>, for example card fees and tax:
        in the pot's settings tap <strong>Add fee</strong> for each one and give it a name and a
        percentage. They are taken off the pot's total (sources plus manual lines) before anything
        is shared, so staff share what is left. Fees stack: each one is taken from what is left
        after the ones above it, so 2% card fees then 20% tax takes 21.6% in total, not 22%.
        Dragging them into a different order does not change the total, only how much each fee
        shows as. The pot's card on the Rota page shows the total before deductions, each fee,
        and the amount available to share.
      </P>
      <P>
        <strong>Manual lines</strong> are either a <strong>£ amount</strong> or a{' '}
        <strong>% of pot</strong> (pick when you add the line). Both can be negative, to take
        money out: for example a cash tips jar of £40, a breakage deduction of −£10, or a card
        fee of −2%. A % line is worked out on the pot's Cash Recon sources plus its £ lines, and
        the card shows what it comes to in £. On the Rota page, tap the <strong>+</strong> /{' '}
        <strong>−</strong> button next to a line to switch between adding and deducting (a
        tablet's number keypad has no minus key). A percentage must be between −100% and 100%.
        A pot never goes below £0.
      </P>
      <P>
        Manual lines save straight away and apply to every week. A line that has had an amount in
        any week shows <strong>Switch off</strong> instead of the bin: weeks with amounts on it keep
        them, and new weeks don&apos;t show it (<strong>Switch on</strong> brings it back). Such a line
        can&apos;t change between £ and %: switch it off and add a new line instead.
      </P>
      <P>
        On the Rota page, the <strong>Tips</strong> section shows a card per pot with where its
        money came from; type this week's amount for each manual line and tap{' '}
        <strong>Save amounts</strong>. Below the cards, a table shows each person's points and
        their share of every pot, with a total per person. The "Distribution" choice that used
        to sit on each Cash Recon service charge source is gone: tip pots replace it. Sources that
        were set to "Distributed to Staff" were moved into a "Staff tips" pot shared by points.
      </P>
      <P>
        <strong>Tip moves and adjustments</strong>, below the table, lets payroll reward or correct
        a week. Tap <strong>New</strong> and choose what to do: <strong>Move</strong> (take from one
        person and give to others, the total stays the same), <strong>Add</strong> (give people
        extra on top of their tips, e.g. a £25 bonus; nobody else loses anything) or{' '}
        <strong>Take out</strong> (remove an amount from people, e.g. £25 for a till shortage; it
        is not passed to anyone). Add and Take out need a reason, which is shown in the list. You
        can't take out more than someone has. For a move, choose <strong>Points</strong> (changes
        everyone's share of every pot shared by points) or <strong>£ amount</strong> (moved after
        all the pots are shared), pick who to take from, then tick one or more people to give to.
        Split it <strong>Equally</strong> (enter the total; pennies left over go to the first
        people), <strong>By £</strong> / <strong>By points</strong> (type each person's amount),
        or <strong>By %</strong> (enter the total and each person's percentage, which must add up
        to 100). You can't move more than the person has, and you can add a note. Every move is
        listed with who, how much, when and the note, and each can be undone on its own (bin
        icon). <strong>Undo all point entries</strong> / <strong>Undo all £ entries</strong> clear a
        week in one go. £ moves and adjustments show in the <strong>Adjusted £</strong> column, and
        the line under the pots shows the total added and taken out. Tips are shown here
        only; they are not added to Cash Recon wages.
      </P>
      <P>
        <strong>Quick +/− nudges.</strong> For small corrections, each person's{' '}
        <strong>Total</strong> in the tips table has a <strong>−</strong> and a{' '}
        <strong>+</strong> button. <strong>−</strong> takes £0.50 of their tips and puts it in the
        week's <strong>Unallocated</strong> pot, shown just above the table.{' '}
        <strong>+</strong> takes £0.50 out of the Unallocated pot and gives it to that person, so
        you can only add what you have taken off someone first. The small red or green figure under
        a total is that person's net change. Whatever is left in the Unallocated pot at the end of
        the week is <strong>carried over to the next week</strong>: next week's box shows it as
        carried over, and you can hand it out there with <strong>+</strong> (anything still left
        carries on again). <strong>Undo all</strong> (with a confirm) puts this week's +/− back as
        they were. Nudges are separate from the tip moves list.
      </P>
      <P>
        <strong>Half-point +/−.</strong> When a pot is shared by points, each person's{' '}
        <strong>Points</strong> also has a <strong>−</strong> and a <strong>+</strong> button
        (Rota page and the Rota dashboard's Tips widget). They work like the £ buttons:{' '}
        <strong>−</strong> takes half a point off someone and puts it in the week's{' '}
        <strong>spare points</strong>, shown in the Unallocated box; <strong>+</strong> gives half
        a spare point to someone, so you take off someone first. Spare points keep their share of
        the pots, so taking half a point off one person doesn't change anyone else's tips; the
        box shows what the spare points are worth. Anything they are still worth at the end of the
        week is carried over to next week with the rest of the unallocated tips. The{' '}
        <strong>Changed</strong> column shows each person's point moves plus their taps.{' '}
        <strong>Undo point taps</strong> (in the box, with a confirm) puts everyone's points back
        as they were before the taps; it doesn't touch the tip moves list.
      </P>
      <H3>Rota dashboard</H3>
      <P>
        The <strong>Rota dashboard</strong> works like the Cash and H&amp;S dashboards: named
        tabs, Edit layout to add, resize and reorder widgets, and any other widget can go on it
        too (see Dashboards).
      </P>
      <DataTable
        head={['Widget', 'Shows']}
        rows={[
          ['Rota grid', 'The week\'s rota, editable the same way as the Rota page. Tap a day heading to select that day.'],
          ['Who\'s on', 'Everyone working the selected day, grouped by shift, plus anyone entered by hours. Day buttons along the top pick the day.'],
          ['Hours and pay', 'The pay table from the Rota page; the title bar shows the week\'s total pay. In Edit layout, Show bank transfer and cash splits each total into Bank and Cash columns by each person\'s Paid by setting.'],
          ['Tips', 'The tip pots and each person\'s share from the Rota page; the title bar shows the total shared with staff this week. In Edit layout, Hide pots / Hide staff shares / Hide moves pick which of its three parts show, so you can add the widget more than once and lay the parts out separately.'],
        ]}
      />
      <H3>The rota on the phone</H3>
      <P>
        On the phone app (<strong>ops.</strong> or the Macaroonie Office app) the{' '}
        <strong>Rota</strong> tile opens this week's rota for the restaurant picked at the top. Use
        the arrows, or swipe across the page, for the week before or after; <strong>Back to this
        week</strong> comes back. Three views:
      </P>
      <DataTable
        head={['View', 'Shows']}
        rows={[
          ['By day', 'A card per day: who is on with their shifts or hours and role, who is off and why (SICK, PTO and so on), anyone off the rota that day (left, or an off-rota period), and the day\'s people and hours. The row of days at the top stays put and jumps to a day; today is picked out.'],
          ['By person', 'One row per person: a box per day with the hours they are on, S for sick, P for holiday (paid time off), U unpaid, A absent, and their hours for the week.'],
          ['Me', 'Your own week. The first time, tap your name (the phone remembers it); Not you? picks again.'],
        ]}
      />
      <P>
        If you can edit the rota, tap a person's day (a row on By day, a box on By person, a day on
        Me) to set each shift <strong>Off</strong>, <strong>On</strong>, <strong>Sick</strong> or{' '}
        <strong>Holiday</strong>, then <strong>Save</strong>. On an hourly rota you set the times
        instead: add hours (or a shift's times) and pick what each period is. <strong>Add
        someone</strong> under a day puts a person who isn't on yet onto it. It saves to the same
        rota as the office, so the grid shows the change straight away; the rest of the week stays
        as it was. People who can only view the rota see it with a View only note, and nothing
        opens. Pay and tips stay in the office.
      </P>
      <InfoBox type="tip">
        Access is set per module in Access: Staff (staff list, roles, rota setup, and changing a
        rule from a week or removing such a change, which need Manage), Rota (view or
        edit the rota), Rota pay (hours and pay, pay overrides and filling Cash Recon wages),
        Rota tips (tip pots, points, tip shares, moves and adjustments) and Rota dashboard.
        Rota pay and Rota tips are separate, so you can, for example, let operators view tips
        without seeing wages. Both are owners and admins only by default. Someone who can see
        only one of them sees just that section on the Rota page and dashboard.
      </InfoBox>
    </section>
  )
}
