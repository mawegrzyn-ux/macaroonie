// src/pages/help/home.jsx
// The Help page's "Home" section. Help.jsx gathers every file in this
// folder (except parts.jsx) and shows them by order, then id.
import { H2, H3, P, InfoBox, DataTable } from './parts.jsx'

export const id = 'home'
export const label = 'Home'
export const order = 15

export function Section() {
  return (
    <section id="home" data-help="">
      <H2>Home</H2>
      <P>
        <strong>Home</strong> is the first page you see after signing in, and the first link in the main menu.
        It is the place to start a shift: a hello that says how much is late and due now, the day at a glance
        (bookings and covers, parties of 8 or more, how many people are on the rota, the day&apos;s sales by till if
        you can see Till reports (your own till and a Loyverse till side by side), and whether the venue is closed
        today), then everything that needs doing at the venue, a few questions for Pepper, your pins and the week
        ahead. It is about the venue in the bar at the top.
      </P>
      <P>
        Everyone who signs in has Home, whatever their role: each person sees the tasks of the areas their
        role can open (the rest are named under the tasks, so nobody is told something is fine when it simply
        isn&apos;t theirs to see). The <strong>Overview</strong>{' '}
        page, also under Home in the menu, has the cards your whole group shares.
      </P>
      <H3>The ask bar</H3>
      <P>
        <strong>Find a page or ask Pepper</strong>, in the bar at the top of every page, finds a page or asks Pepper. Tap
        it, press <strong>Ctrl+K</strong> (Cmd+K on a Mac), or press <strong>/</strong> when you aren&apos;t typing in a
        box. Type a few letters or what you want to do
        (<strong>&ldquo;rota&rdquo;</strong>, <strong>&ldquo;fridge temperatures&rdquo;</strong>,{' '}
        <strong>&ldquo;change staff pay&rdquo;</strong>) and the pages that fit show straight away, with what
        each is for and where it sits in the menu, then any saved reports whose name fits. Tap one to open
        it. Finding a page this way never waits for Pepper and works with Pepper switched off.
      </P>
      <P>
        The last row is always <strong>Ask Pepper</strong> with your words. Tap it, tap{' '}
        <strong>Ask</strong>, or press <strong>Enter</strong> without picking a row, and Pepper opens at the
        side and carries on the chat you had open, with your question added (tap the plus at the top of the panel for a fresh chat). When Pepper answers with a page, it shows a
        card with the page&apos;s name as your menu has it (the standard name beside it if your group renamed it), where it
        sits in your menu (or Not in your menu, for a page you can open that your menu leaves out), the venue, day or tab
        it opens at, and{' '}
        <strong>Open</strong>. With a keyboard, the arrow keys move through the rows, Enter opens the one lit,
        and Escape clears the box. On Home, under the tasks, a few questions for the day (Brief me on today, What
        is booked for tonight?) ask Pepper in one tap.
      </P>
      <P>
        <strong>Recent.</strong> While the box is still empty it shows up to five{' '}
        <strong>Recent</strong> pages: the pages you opened lately, newest first, with the names your menu gives them.
        Tap one to go back to it. With a keyboard, <strong>Ctrl+K</strong>, the <strong>Down</strong> arrow and{' '}
        <strong>Enter</strong> take you back to the page you were on before; Enter with no page lit does nothing.
        The first letter you type swaps them for the search results. The page you are on, Home, the phone pages,
        pages that open one record (a saved report, a design) and pages no longer in your menu are left out, and each
        opens as it does from the menu, without a venue or tab. It comes from your own record of pages opened (see Usage
        record), which nobody else sees, and nothing is kept in the browser. On a device marked as shared (Settings,
        Shared devices) Recent doesn&apos;t show at all, because everyone there uses the same sign-in.
      </P>
      <H3>Your reminders</H3>
      <P>
        Something to ring, order or ask about later: tap <strong>Add a reminder</strong>, type what it is, pick the day
        and the time, and choose whether it comes once, every day, Monday to Friday, every week or every month. The
        window says when it will first come before you set it. You can also say it to Pepper:{' '}
        <em>&ldquo;remind me at five to ring the gas man&rdquo;</em>.
      </P>
      <P>
        When its time comes it goes to your own phone or computer, where your notices are on (Settings, My notices), and
        shows at the top of every page until you answer it. Tap <strong>Done</strong> to tick it off,{' '}
        <strong>Later</strong> for ten minutes, an hour or tomorrow. <strong>Change</strong>, here and on the phone&apos;s
        Today, is for other words, another time or to delete it. A reminder that repeats goes on by itself: Done is for this time only, and one you never
        answer gives way to the next. <strong>Put back</strong> undoes what you just tapped.
      </P>
      <InfoBox type="info">
        Only you see your reminders: not your manager, not in reports, and not on the list of tasks above. They only tell
        you; they don&apos;t do anything by themselves. They come in your quiet hours too, because you picked the time.
        On a shared device they show only while you are switched in with your office PIN, and notices about them never go
        to one. Done ones are cleared after 30 days.
      </InfoBox>
      <H3>Your pins</H3>
      <P>
        Pins are your own shortcuts: the pages you open most, one tap away. Tap <strong>Pin a page</strong> (or{' '}
        <strong>Change your pins</strong> once you have some), then tap a page under <strong>Add a page</strong>; type a
        few letters to narrow the list. You can pin up to 12 pages, and only pages
        in your own menu.
      </P>
      <P>
        A pin can open its page at one venue, and on pages with tabs at one tab: Rota at Ware, or Food safety on
        its Holds tab. Pick them in the pin&apos;s row; leave them
        as they are and the page opens as it normally does. Give a pin a name of your own, or
        leave the box empty to use the page&apos;s name. Drag a row by its grip (the six dots) to change the order, and
        tap the cross to take a pin off. Nothing changes until you tap <strong>Save your pins</strong>; Cancel leaves
        your pins as they were.
      </P>
      <InfoBox type="info">
        Pins are kept with your login, not in the browser, so the same pins show on the office computer, the
        tablet at the host stand and your phone&apos;s browser. Nobody else sees them, and nobody is told what
        you pinned. If your role loses a page, its pin stops showing.
      </InfoBox>
      <H3>Suggested for you</H3>
      <P>
        Under your pins, Home suggests up to four more pages (three on a tablet), in dotted boxes so they never
        pass for pins. Each says why on its second line. The reasons come from rules, except the note on a page
        suggested to your role, which a person wrote, or confirmed on a card from Pepper:
      </P>
      <DataTable
        head={['Reason shown', 'When']}
        rows={[
          ['2 tasks late here, 1 task skipped today', 'Tasks on your list at this venue that are late or were skipped point at that page (Food safety, Cash-up, the Rota...). These come first.'],
          ['Suggested by Sam: Log the hold checks here', 'Someone who designs the menu suggested the page to everyone in your role, with a note: their own, or one Pepper drafted from the role\'s description and they confirmed (see Suggest a page to a role).'],
          ['No fridges set up at Ware yet', 'Something isn\'t set up that the day\'s checks need, shown to people who can set it up (Manage on Food safety).'],
          ['You open this most Fridays around now', 'You opened the page within an hour of now on at least three of the last six same weekdays.'],
          ['You open this most days', 'You opened the page on at least five of the last fourteen days.'],
          ['You run this most weeks', 'A report you ran yourself in at least three of the last four weeks (one you can still open).'],
        ]}
      />
      <P>
        Tap a suggestion to open it (at the venue Home shows, and the tab its reason is about, where the page
        has them). The pin button beside it adds it to your pins. The cross dismisses it: it stays away for 14
        days, and one suggested to your role stays away for good. A page you have pinned, one your role can&apos;t
        open and Home itself are never suggested. The habits are worked out from your own record of pages
        opened, which nobody else sees.
      </P>
      <H3>Suggest a page to a role</H3>
      <P>
        If you can manage the menu (<strong>Side menu</strong>, an owner by default), you can point a team at a
        page: on the <strong>Side menu</strong> page, under <strong>Suggested to roles</strong>, tap{' '}
        <strong>Suggest a page</strong>; or in <strong>Your pins</strong> on Home, tap the megaphone on a pin&apos;s
        row. Pick the page, the venue and tab it should open at (where the page has them), the role, and a short
        note (140 characters at most), and whether it is signed with your name or your role. Everyone in that
        role sees it on Home as <strong>Suggested by</strong> you, with your note, until they pin the page or
        dismiss it. Take one back from the same list (it asks first). Pepper can also pick pages for a role from
        its role description, each with a short note; once you confirm its card they show the same way, signed
        with your name (Help, Pepper, Role descriptions and pages suggested to a role).
      </P>
      <H3>Your venues</H3>
      <P>
        If you look after more than one venue and have Manage on <strong>Venues</strong> (owners and admins by
        default), Home has <strong>Your venues</strong> above the tasks: every venue, the one that needs someone most
        first. The chips say why: tasks late, checks out of range, a cash-up missing, devices offline, tasks
        skipped today. Beside each venue, <strong>today</strong> and <strong>week</strong> are the share of its
        tasks done in time (finished before they went late, out of those that were due); a dash means nothing was
        due yet. The figure at the top is the same for all of them together. Tap a venue to work there: Home and
        every other page go to it.
      </P>
      <P>
        The figures come from the record Macaroonie keeps of each venue&apos;s tasks every five minutes, so they can
        be a few minutes behind the venue&apos;s own list. They are by venue and never by person. The order: late tasks and checks out of range count 3 each, a missing cash-up and a device offline 2, a skip
        1; ties go to the venue with less done in time today.
      </P>
      <H3>This week: weather and local news</H3>
      <P>
        Under the tasks, <strong>This week</strong> shows the venue&apos;s next seven days from Local
        info. First a forecast for each day: the highest and lowest temperature, and the rain when there is
        1 mm or more; a day with a weather warning is red, one worth knowing about amber, and a day the
        forecast hasn&apos;t reached stays empty. Then up to five local news items (roadworks, events,
        incidents), the soonest first and the loudest first on the same day, each with when and where it is
        on and a <strong>Source</strong> link when it has one. <strong>3 more in Local info</strong> (or
        however many are left) opens the rest.
      </P>
      <P>
        Between the days and the news, <strong>Today by the hour</strong> shows the rest of today, from the
        hour before now: each hour&apos;s weather and temperature, with the chance of rain for the hours ahead
        (dashed) and how much fell for an hour already past (grey, recorded). Swipe it sideways for the
        evening.
      </P>
      <P>
        The forecast and the news come from what Pepper looks up for the venue, and from the events your
        team types in, including those saved for every venue (Local info, What Pepper looks up and Add an
        event). The card shows for people whose role can see Local info. When nothing is held for the week,
        people who can manage Local info get a line pointing at it and everyone else sees nothing. On the
        phone, the Today page shows the same card under the greeting.
      </P>
      <H3>Where the tasks come from</H3>
      <P>
        Tasks are worked out from your own set-up and records, not by Pepper, so the list is
        there even when Pepper is switched off. They update every minute and when you tap Refresh.
      </P>
      <DataTable
        head={['Task', 'Shows when']}
        rows={[
          ['Fridge and freezer check', 'A check time in Food safety settings has fridges not logged yet'],
          ['Hot and cold hold check', 'A hold check time has stations not logged yet'],
          ['Cooking checks', 'A cooking session has fewer checks than it needs'],
          ['Corrective action needed', 'A reading (fridge, hold, cooking or delivery) is out of range with no corrective action'],
          ['A checklist', 'A checklist due today, this week or this month is not finished'],
          ['H&S action', 'An open action log entry is due today or overdue'],
          ['Send the order to...', 'A supplier order is waiting to be sent (Late once the supplier\'s cut-off for its delivery day has passed)'],
          ['Book in the delivery from...', 'A supplier order sent earlier is due to arrive today, or its day has gone and it was never booked in (Late)'],
          ['Order from...', 'You fill in orders, today is the last day to order for their next delivery, and they usually deliver to this venue that weekday. It goes once the order is placed or sent for approval'],
          ['Change the order sent back', 'A manager sent an order back: change it and ask again'],
          ['Supplier orders waiting for approval', 'Someone asked for an order and you can approve orders'],
          ['Chase the credit note from...', 'Goods went back to a supplier 14 or more days ago and their credit note hasn\'t come (Late; recording it needs Order approval)'],
          ['Today\'s cash-up', 'The venue is open today; due when it closes (the latest doors close, else last orders, on the booking schedule). It goes once the day is sent in'],
          ['Cash-up for ... not sent in', 'Yesterday\'s cash-up isn\'t sent in (and the venue was open). Earlier days of the last week too, once the venue uses Cash-up: a cash-up started or sent in on any day of this week or last'],
          ['Wages to pay for the week of ...', 'Last week\'s cash wages aren\'t all paid: what is due in cash (each total less what goes by bank) is more than what has been marked paid'],
          ['Online orders waiting', 'Online orders are waiting to be accepted'],
          ['Booking email failed', 'A booking email to a guest failed or bounced today (Emails sent). It stays failed in the log, so mark it done once dealt with'],
          ['Review to check', 'A review is waiting in the To check inbox (Reviews). One or two stars: Now'],
          ['Signage screen offline / Till offline', 'A signage screen, till, kitchen screen, kiosk or venue hub stopped answering while the venue trades (from its first sitting, less half an hour, to closing; with no sittings that day, kit seen in the last three hours)'],
          ['... is sold out', 'A dish is sold out on the till, online and signage screens. Put back on opens the sold out window'],
          ['Next week\'s rota is empty', 'From Thursday, when nobody is on next week\'s rota yet (Late at the weekend)'],
        ]}
      />
      <P>
        A task goes away by itself once the record exists: log the reading, tick the checklist, send the
        order. Closed days expect no fridge, hold or cooking checks when your group follows opening days
        in H&amp;S settings. You only see the areas your role can see; the page says which ones it left out.
      </P>
      <H3>Late, Now, Next and Later</H3>
      <DataTable
        head={['Group', 'Means']}
        rows={[
          ['Late', 'More than 30 minutes past its time, or overdue by nature (a reading needing an action, an earlier day\'s cash-up, last week\'s wages)'],
          ['Now', 'Due within 30 minutes either side, or due some time today with no set time'],
          ['Next', 'Due in the next two hours'],
          ['Later', 'Later today, or due this week or month'],
        ]}
      />
      <H3>Doing a task from the page</H3>
      <P>
        Each task has one button. Fridge, hold and cooking checks, checklists, cash-ups and wages open
        right on the page, the same forms as the Food safety, Checklists and Cash-up pages: type the
        readings, tick the tasks or fill the day in, then tap <strong>Done</strong>. <strong>Open the
        page</strong> takes you to the page itself. Other tasks (a supplier order, online orders) open their
        page. If your role can only view an area, the button says <strong>Look</strong> and nothing in the form
        can be changed.
      </P>
      <H3>Give a task to someone, put it off or skip it</H3>
      <P>
        The <strong>...</strong> button beside a task opens what else you can do with it, each saved on its own:
      </P>
      <DataTable
        head={['Action', 'What it does']}
        rows={[
          ['Give it to someone', 'Pick who does it: only people whose role can do the task are listed. Their name (or You) shows on the task. Pick Nobody to clear it'],
          ['Later', 'Take it off the list for 30 minutes, 1, 2 or 4 hours, or until a time you pick. It comes back by itself (and sends no notices meanwhile)'],
          ['Skip today', 'Take it off the list for the rest of the day. A reason is required: pick one or type your own. Skips and their reasons are kept and shown to the managers'],
          ['Mark done', 'Only for tasks the list can\'t see finish (a report alert, a failed email, kit offline): off the list for the day'],
        ]}
      />
      <P>
        Whatever was put off, skipped or marked done shows under the tasks in <strong>Off today&apos;s list</strong>,
        with the reason or the time it comes back; <strong>Bring back</strong> puts it on the list again. You can
        change a task where your role can do the everyday work of its area (Use, or View where the area has no Use).
        Every change is kept in the task&apos;s history. When part of the list couldn&apos;t be loaded (Home says
        which part), a change may say so too: try it again a moment later.
      </P>
      <H3>Skipped today and For review</H3>
      <P>
        If you manage an area, <strong>Skipped today</strong> under the tasks lists the day&apos;s skips at each of
        your venues with their reasons, never by person. The report subjects <strong>Today tasks by
        site</strong> and <strong>Today task changes</strong> (Reports, Your group) count what was finished, went
        late or was skipped, venue by venue. Under the week, <strong>For review</strong> says how many things are
        waiting for you (Pepper&apos;s cards, orders to approve, invoices to book in) and opens the For review page.
      </P>
      <H3>Cash-ups and wages on Home</H3>
      <P>
        <strong>Do the cash-up</strong> (or <strong>Carry on</strong> for a day already started) opens the
        day&apos;s declaration: income, service charges and tips, takings, expenses, the wages paid that day
        and the notes, as on the cash-up day page. It saves as you go, and the foot of the window says
        whether it is saved. When the day is right, tap <strong>Send in</strong>: the task goes. An owner or
        admin sees <strong>Open it again</strong> once it is sent in. Send in only appears once the
        day&apos;s figures have loaded, so a quick tap can&apos;t save an empty day over them.
      </P>
      <P>
        <strong>Pay wages</strong> opens last week&apos;s wages list (who, the total, what was paid in cash and
        on which day, the notes), the same list as the Wages page. Mark what you hand over, or tap
        <strong> Pay everyone in full</strong>, then <strong>Save</strong>. The list saves only on Save: if you
        close it with changes not saved, it asks first (<strong>Keep editing</strong>,
        <strong> Close without saving</strong> or <strong>Save and close</strong>). The task goes once every
        cash wage is paid.
      </P>
      <P>
        On the phone, the Today page does the same, and <strong>Open the page</strong> goes to the phone&apos;s
        Cash-up and Wages pages. The Cash-up tile on the phone shows how many of these are waiting.
        Doing a cash-up or paying wages needs Manage on Cash-up; with View you can look but not
        change anything.
      </P>
    </section>
  )
}
