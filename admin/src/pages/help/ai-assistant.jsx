// src/pages/help/ai-assistant.jsx
// The Help page's "Pepper (AI assistant)" section. Help.jsx gathers every file in this
// folder (except parts.jsx) and shows them by order, then id.
import { H2, H3, P, Mono, InfoBox, DataTable } from './parts.jsx'

export const id = 'ai-assistant'
export const label = 'Pepper (AI assistant)'
export const order = 360

// ── PEPPER (AI ASSISTANT) ───────────────────────
export function Section() {
  return (
    <section id="ai-assistant" data-help="">
      <H2>Pepper (AI assistant)</H2>
      <P>
        Pepper is Macaroonie's assistant for staff. Ask it questions and give it jobs in your
        own words, about any part of the app: what's booked tonight, who's working, which
        H&S checks are still to do, how yesterday's cash up came out, which online orders are
        waiting, a dish that has sold out, a supplier order or a menu price. It works with your
        own permissions and never changes anything until you press Confirm on the card it
        shows. There are four ways in:
      </P>
      <DataTable
        head={['Where', 'Who', 'What it can do']}
        rows={[
          ['Ask Pepper (the sparkle at the top right), the Pepper page, and Pepper in the phone app', 'Staff', 'Everything in "What Pepper can do" below, in the areas your role can see'],
          ['Your own AI app (Claude, Cursor and others) through the staff connector', 'Staff', 'The same as Ask Pepper, with your own permissions'],
          ['The AI chat block on your website', 'Guests', 'Answer questions, book a table, change or cancel a booking'],
          ['Guests\' own AI apps through Macaroonie\'s public connector', 'Guests', 'Find your restaurants, book, change or cancel'],
        ]}
      />
      <P>
        The two guest chats aren't called Pepper: they speak for your restaurant, and they can
        only book, change and cancel tables.
      </P>
      <H3>Asking Pepper</H3>
      <P>
        Press the sparkle button at the top right of any page (<strong>Ask Pepper</strong>) to open the chat on the right of any page, or open the{' '}
        <strong>Pepper</strong> page. Ask in your own words, for example
        {' '}<em>"What's booked tonight?"</em>, <em>"Who's working tomorrow?"</em> or
        {' '}<em>"Move the Smith booking to 8pm"</em>. Venues, people, dishes, suppliers and the
        rest can be named the way you'd say them; if a name could mean more than one, Pepper
        asks which.
      </P>
      <P>
        If you ask for a detail Pepper can&apos;t take (a stock count dated last night, half a transfer), it tells you,
        and doesn&apos;t leave it out quietly.
      </P>
      <P>
        Pepper never changes anything on its own. When it wants to make a change it shows a
        card with the exact details and a button that says what it does (such as{' '}
        <strong>Save rota</strong> or <strong>Refund</strong>). Nothing happens until you press
        it; press <strong>Cancel</strong> if it's wrong. Each card works once. A card you leave unanswered
        waits on your <strong>For review</strong> page for up to 7 days, so you can approve it later (a table
        held for a guest still runs out on its own time). When something is best done on a page (a full report, setting something
        up, dragging on the timeline), Pepper gives you a link to that page. Pepper&apos;s links in the chat only
        ever open pages of Macaroonie: an address of anywhere else shows as words, not as a link.
      </P>
      <P>
        What it can do follows your role: if you can only view the rota, it can tell you who is
        working but can't change the rota, and it shows pay and tips only if your role can see
        them. Earlier chats are under <strong>Earlier chats</strong> (the clock button in the
        panel): name one with the pencil, save a copy with the download arrow, and delete one
        with the bin button (see Naming and exporting a chat below).
      </P>
      <P>
        Pepper&apos;s answer appears as it is written, with a line under it saying what it is
        doing (thinking, looking something up, getting a card ready). A card that turns up
        while Pepper is still working can be pressed once the answer has finished.
      </P>
      <P>
        A chat takes one message at a time. While Pepper is working on one, the send button
        waits and what you type stays in the box; wait for the answer, then carry on. A long job
        (a whole menu from a photo, a big price list) can take a few minutes. If it runs past
        about ten, Pepper stops between steps and asks you to say <em>carry on</em>, and picks
        up where it left off. If your connection drops (a phone changing networks), the chat
        says so and shows <em>"Still working on the last message"</em> until Pepper has
        finished; the answer then appears by itself.
      </P>
      <P>
        Everyday questions are answered by a faster model; Pepper moves to its most capable one
        for photos and files, building a menu, importing a price list and long chats, and stays
        on it for the rest of that chat. You don&apos;t need to do anything for this.
      </P>
      <P>
        If Pepper can&apos;t help with a request, it says so and leaves that message out of the
        chat, so the next one isn&apos;t held up by it.
      </P>
      <H3>What Pepper can do</H3>
      <DataTable
        head={['Area', 'Ask things like', 'Follows your permission for']}
        rows={[
          ['Bookings', '"Is there a table for 4 on Friday at 7?", "Book a table for 2 at 7 tonight for Sam Jones", "Mark the Patel booking arrived"', 'Bookings'],
          ['Tables during service', '"Which tables are free?", "Walk-in, four people, table 3", "Give table 4 another half hour", "Move the Patels to table 12"', 'Bookings'],
          ['Customers', '"What\'s Jane Smith\'s phone number?", "Take her off the newsletter", "This guest asked us to delete their details"', 'Customers'],
          ['Opening times, closures, tables, booking rules', '"When can people book on Sunday?", "Close Ware on 25 and 26 December", "Let people book up to 60 days ahead"', 'Booking hours, Tables, Booking rules'],
          ['Health & safety', '"Which checks are still to do today?", "Walk-in fridge is 4 degrees", "Tick everything on the opening checklist"', 'Checklists, Food safety, Action log'],
          ['Staff and the rota', '"Who\'s working tomorrow?", "Put Jo on Tuesday lunch", "Sam is off sick on Friday", "Copy last week\'s rota", "Jo\'s last day is 30 November"', 'Staff & rota setup, Rota, Rota pay, Rota tips'],
          ['Cash up and wages', '"How did yesterday\'s cash up come out?", "The card machine was £1,240", "Add £12 for milk", "Mark Jo\'s wages paid", "Fill this week from Loyverse"', 'Cash-up'],
          ['Online orders and sold out', '"Any orders waiting?", "What did order 12 ask for, and what\'s their number?", "Accept 12, ready in 20 minutes", "Refund order 7", "Pause online orders", "Pad Thai is sold out"', 'Online orders'],
          ['Gift vouchers', '"Did the email for voucher V10000234 go?", "What is left on Sam\'s voucher?", "Send it again", "Extend it to June"', 'Gift vouchers'],
          ['Recipes', '"Put 40 g of cheddar in the burger, not 30, and take the gherkin out", "The curry sauce makes 5 litres now", "I have checked the garlic butter: make it live", "What does the burger cost?"', 'Recipes; Costing for what things cost'],
          ['Loyalty', '"How many points does Sam Patel have?", "Give Sam 50 points, we missed them on Friday", "Give them a free coffee to say sorry", "Add Jo Bell, jo@example.com, they agreed to join", "How do our points work?"', 'Loyalty members; Loyalty too for rewards, adding someone and how it works'],
          ['Devices', '"Is everything working at Ware?", "Is the kitchen printer out of paper?", "Which venues have something offline?"', 'Store tech, Digital signage'],
          ['Till and kitchen', '"What did the till take yesterday?", "Any checks still open?", "How fast was the kitchen on Saturday?"', 'Till reports'],
          ['The kitchen now', '"How many tickets are late?", "What is on order at the grill?", "The fryer is broken, close it", "Print the bar\'s lost tickets again"', 'Store tech; Till reports too for lost tickets'],
          ['Several venues', '"Which of my places needs me most right now?"', 'Venues manage'],
          ['What Pepper did', '"What did you change for me yesterday?", "Is anything waiting for me?"', 'Everyone: your own. Everyone\'s changes for a manager of Pepper'],
          ['Kitchen flow', '"Where does the cheesecake go in the kitchen?", "Switch the kitchen to Grill down", "Send desserts to Cold"', 'Store tech'],
          ['Reports and figures', '"What were net sales by server last week?", "Which dishes sold most on Fridays?", "Run Sales by day for October", "Save that as a report", "Share it with the managers"', 'Reports, and the area a report is about'],
          ['Menus', '"Which dishes are free from peanuts?", "Pad Thai is £11.75 now", "Publish the menu on Monday at 9am"', 'Menus'],
          ['Supplier orders', '"Order 3 boxes of tomatoes and fill in the usual amounts of the rest", "Which deliveries are due today?"', 'Supplier orders, Supplier orders setup'],
          ['Website and marketing', '"Is the website up to date?", "Publish the website", "Put a banner up: closed today", "Switch off the lunch deal", "Any new reviews?", "Make our main colour a darker red", "Which signage screens are offline?"', 'Website, Promotions, Digital signage, Guest emails'],
          ['Support', '"Log an issue: the card machine keeps disconnecting", "Ask for a feature: split bills by seat"', 'Reported problems, Feature requests'],
          ['Logins', '"Sam has left, stop his login", "Let Jo sign in again"', 'The owner only'],
          ['Finding a page', '"Where do I change the opening times?"', 'The pages you can open'],
          ['How the app works', '"How do I set up tip pots?", "Where do I add a fridge?", "What does variance mean?"', 'Everyone who can use Pepper'],
          ['Your day in one go', '"Brief me on today", "What\'s on at Ware tomorrow?"', 'Each part follows its own area'],
          ['Looking things up on the web', '"What does the Food Standards Agency say about cooling rice?", "Is there a recall on this brand of hummus?", "When does the Ware Christmas market start?"', 'Everyone who can use Pepper, once web search is switched on in Settings'],
        ]}
      />
      <P>
        In some designers, Write with Pepper writes the words; each designer&apos;s Help says what it writes.
        What Pepper can&apos;t do yet, page by page, is listed in <strong>Developer notes</strong>, for those who can open that page.
      </P>
      <H3>Asking about the page you&apos;re on</H3>
      <P>
        When you open Ask Pepper, a small label above the message box shows
        which page is behind the panel, for example{' '}
        <em>About: Rota · Ware · week of 13 Oct</em> or <em>About: Food safety · Ware · Mon 19 Oct</em>.
        Pepper is told the page and the venue and day or week it is showing, so you can ask
        {' '}<em>"Who is on this week?"</em> or <em>"What still needs doing here?"</em> without
        naming the venue or date. If you name a different venue or day, Pepper goes by what you
        say.
      </P>
      <P>
        On a report, the label shows the report and the period it shows{' '}
        (<em>About: Reports · Sales by day · 2 Nov to 8 Nov</em>), and Pepper is told which report
        is open, the period and the venues you picked, so <em>"Why is Tuesday low?"</em> or{' '}
        <em>"Show this by hour"</em> is about that report. In the builder Pepper is told what the
        report is about. Pepper is only told a report&apos;s name when you can open it yourself.
      </P>
      <P>
        Tap the label to stop sending the page for this chat (it then reads{' '}
        <em>Not sending</em>); tap it again to start. The label follows you as you move
        between pages with the panel open. The Pepper page doesn&apos;t send a page.
      </P>
      <P>
        In the phone app Pepper is told which venue the phone is at, so &quot;the walk-in is reading 3&quot;
        needs no venue said. It is the one chosen at the top of the Pepper page, the same as on Today; with none
        chosen yet, Pepper asks. A shared device is at the venue it belongs to, unless you pick another for now. Name another venue and
        Pepper uses that one, and a card says which venue it is for. Links in an answer open the phone&apos;s
        own page where there is one, at the venue and day they are about.
      </P>
      <P>
        Every message also tells Pepper today&apos;s date and the time at your venues, wherever you
        ask from (the panel, the Pepper page or the phone), so &quot;today&quot;, &quot;tonight&quot; and
        &quot;Saturday&quot; mean the right day. If Pepper ever answers about the wrong day, tell it the
        date and it will look again.
      </P>
      <H3>Your day in one go</H3>
      <P>
        Ask <em>"Brief me on today"</em> (or for another day or venue) and Pepper puts the day
        together in one answer, leading with what needs doing: bookings and big parties, who is
        working, health & safety checks still due and readings out of range, supplier
        deliveries due, yesterday&apos;s cash-up, online orders still open, dishes sold out,
        booking emails that failed and signage screens that are offline. A part your role
        can&apos;t see is left out, and Pepper says which ones.
      </P>
      <H3>Opening a form from Pepper</H3>
      <P>
        Ask Pepper to open a form and it puts a card in the chat with an <strong>Open</strong> button:{' '}
        <em>&ldquo;do today&apos;s cash-up&rdquo;</em>, <em>&ldquo;open the closing checklist&rdquo;</em>,{' '}
        <em>&ldquo;I&apos;ll do the order&rdquo;</em>, <em>&ldquo;add an H&amp;S action&rdquo;</em>,{' '}
        <em>&ldquo;who&apos;s on Saturday&rdquo;</em>. Open shows the same form its page uses, over the
        chat, and it saves through the page&apos;s own Save. The forms: fridge and freezer, hot and cold
        hold, cooking and delivery checks; corrective actions for the day&apos;s readings out of range; a
        checklist; the cash-up; the week&apos;s wages; the day&apos;s expenses with receipts; sold out
        dishes; the rota for a day; a supplier order; a new H&amp;S action; a new booking; and a
        booking&apos;s details to change. Each needs access to its area, and shows read only when your
        role can look but not change.
      </P>
      <P>
        When you have just one reading or one change to make (<em>&ldquo;the walk-in is reading 3&rdquo;</em>,{' '}
        <em>&ldquo;book Jane for 4 at 7&rdquo;</em>), Pepper makes it straight away with a Confirm card
        instead of a form: the card is where you check it.
      </P>
      <H3>Values Pepper fills in</H3>
      <P>
        Pepper can put into the form what you told it, or what a photo or document you gave it says:
        the supplier, the items and quantities, notes, the guest&apos;s name and party size, or a reading
        you said yourself (<em>&ldquo;fridge 2 is 6&rdquo;</em>). It never works out or guesses a reading, a count
        or an amount: a temperature goes in only when you said the number. The card in the chat lists
        what Pepper filled in.
      </P>
      <P>
        In the form each value Pepper put in is tinted and marked <strong>Filled by Pepper</strong>. Check
        it: change it if it is wrong, or press <strong>OK</strong> beside the mark. On the fridge and hold
        grids and an order&apos;s quantities, nothing is saved until you press OK or change the value, and an
        order can&apos;t be placed while one of Pepper&apos;s quantities is still waiting (<strong>OK all</strong>{' '}
        takes them all). Everything else saves only when you press the form&apos;s own Save.
      </P>
      <P>
        The Today forms take what you say too. <strong>Cooking checks</strong>: the dishes and core
        temperatures you said are listed at the top; open each, check it and press OK to save it.{' '}
        <strong>A checklist</strong>: the tasks you said are done are marked; press OK or tick the box to save
        each tick. <strong>The cash-up</strong>: the amounts you said go in their lines, marked, but count in neither
        the totals nor what is sent in until you press OK beside each one or type over it (a note at the top says
        so).{' '}
        <strong>The wages</strong>: each person&apos;s total and cash paid go into the week, marked. OK there only
        says you have checked the row: nothing is kept until you press Save. <strong>Sold out</strong>: the dishes you named are marked with the button Pepper picked (today or
        until back on); OK marks them. <strong>The rota for a day</strong>: Pepper works out the change the way
        it does when it changes the rota itself, lists it above the grid and marks the cells (taking someone off
        clears their day); nothing changes until you press Save rota. Cash-up amounts and pay are like temperatures: Pepper puts them in only when
        you said the number yourself, in digits (&ldquo;eighty&rdquo; is left for you to type).
      </P>
      <P>
        When Pepper records a stock count for you (a card with Confirm), each quantity has to be a number you
        said in that message too; if one isn&apos;t, Pepper asks you for it rather than working it out.
        &ldquo;We&apos;ve run out of limes&rdquo; counts as none.
      </P>
      <H3>Saved forms and drafts</H3>
      <P>
        Once you save a form you opened from the chat and close it, its card shows a short line of what
        was saved, with an <strong>Edit</strong> button that opens the form again. The line stays when you
        come back to the chat later or on another device, and Pepper knows what you saved.
      </P>
      <P>
        A delivery check, an expense, a corrective action, a new H&amp;S action and a new booking keep what
        you have typed but not saved as a draft, for you only: close the form, reload the page or pick it up on
        another device and it is still there. The draft goes when you save the form, and drafts left for a
        week are cleared.
      </P>
      <H3>Confirm cards</H3>
      <P>
        Pepper never changes anything until you press Confirm on its card. The card shows what will change
        in the words you would check it by: the venue, the day, the name, the total. When it changes
        something that is already there, it shows <strong>Now</strong> beside <strong>After</strong>, so you
        can see the before and after at a glance (a dish going from on to sold out, a booking from 19:00 to
        20:00, a guest&apos;s phone number). Prices show each dish&apos;s price now and after (its options too),
        a supplier price its price, pack and VAT, the rota each person&apos;s day as it is and as it will be,
        booking rules each rule, and a staff member&apos;s name, role, pay and leaving date.
      </P>
      <P>
        Some cards let you correct a detail in place: press <strong>Change</strong> on the card, fix the time,
        the party size, the reading, the amount or the note, and press Confirm. The change is checked
        again with the same rules before anything is saved, so a time the venue doesn&apos;t take or an
        amount below zero is refused on the card, and nothing changes.
      </P>
      <P>
        How careful a card is depends on what a mistake would cost:
      </P>
      <DataTable
        head={['Kind of change', 'Examples', 'What the card asks']}
        rows={[
          ['Can be undone', 'Sold out, pausing online orders, the website banner, the brand\'s logo, colours and layout, ticking a checklist, a local event, a supplier out of stock, logging a check', 'One tap on Confirm. Afterwards the card offers Undo for 10 minutes where the change can be put back'],
          ['Checked before it runs', 'Bookings, the rota, prices, menus, orders and refunds, cash-ups and expenses, reports that are sent', 'One tap on Confirm, with the before and after where there is one. No Undo: change it back yourself if needed'],
          ['Signed off with a typed word', 'Anything deleted, a guest\'s or customer\'s details, staff details, pay, tips and wages, allergen information', 'Type the word the card shows (a guest\'s surname, or CONFIRM) before Confirm works. Never by voice'],
        ]}
      />
      <P>
        A spoken yes only ever confirms a check (a fridge, hold or cooking reading, or a checklist tick), and
        only when your group has switched it on. A card that needs a typed word can never be confirmed by
        voice.
      </P>
      <P>
        Pressing Confirm twice, on two devices or after a dropped connection does the change once: the card
        simply shows how it went the first time.
      </P>
      <H3>Undoing a change</H3>
      <P>
        After a change that can be undone, its card shows <strong>Undo</strong> with the time it is open until,
        10 minutes after you confirmed. Undo puts things back as they were straight away, with no second card:
        the dish back on (or still sold out, if it was before), online orders taking again, the old banner, the brand&apos;s old colours,
        the tasks unticked, the event off the calendar. The card then says <strong>Undone</strong>, and Pepper
        knows. Only the person who confirmed a change can undo it. After 10 minutes, ask Pepper to change it
        back or change it on its page. A logged reading has no Undo: a food safety record can only be
        corrected by logging the check again.
      </P>
      <H3>Done by Pepper</H3>
      <P>
        <strong>Done by Pepper</strong> (in the menu under Home, after Pepper) opens with how many changes
        Pepper made for you today and how many didn&apos;t go through. Each one says what it was, when, who
        asked and at which venue, what the card showed with its before and after, and how it stands:{' '}
        <strong>Done</strong>, <strong>Undone</strong> or <strong>Didn&apos;t go through</strong>, with why.
        One that needed a typed word says so. Undos show as their own lines. Pick a venue and a day, or{' '}
        <strong>Every day</strong>. You see your own changes; an owner or anyone who manages Pepper can switch to{' '}
        <strong>Everyone&apos;s</strong> to see who asked for each. The list is by time only: it never ranks
        people. <strong>Undo</strong> is there too for 10 minutes, on your own changes that have one. If it
        can&apos;t put a change back, the reason shows under it and the change stays.
      </P>
      <P>
        To see how Pepper&apos;s cards are answered, run the report <strong>Pepper&apos;s cards: approved, changed
        and turned down</strong> (Reports, starters). By kind of change it counts the cards approved as made,
        those changed on the card first, turned down, left to expire or undone after, and the median age of the
        cards still waiting For review. It needs Manage on Pepper, and it never shows what a card said.
      </P>
      <H3>For review</H3>
      <P>
        <strong>For review</strong> (in the menu under Home, after Pepper; Home shows how many things wait, with
        a link) opens with what waits for you, and has two tabs. <strong>Waiting</strong> lists what has to be
        looked at before it takes effect: Pepper&apos;s cards you didn&apos;t answer (they wait 7 days, and each
        says until when), supplier orders waiting for your approval, and invoices Pepper read for a delivery
        nobody has booked in yet. Each shows what it is, where it came from (which chat, who asked) and the
        change, now and after. A card also says how careful to be: <strong>Easy to put right</strong>,{' '}
        <strong>Check it first</strong> or <strong>Can&apos;t be taken back</strong>.
      </P>
      <P>
        What you answer stays in its place and says how it went: approved, with what changed and until when
        you can undo it, or that it didn&apos;t go through and why. <strong>See what changed</strong> opens Done
        by Pepper. It goes from the list when you leave the page.
      </P>
      <DataTable
        head={['Item', 'To go ahead', 'To change it first', 'To say no']}
        rows={[
          ['Pepper\'s card', 'Approve runs it, the same as its Confirm (type its word first for a card that needs one)', 'Change it in the chat opens the chat it came from', 'Reject asks first: nothing changes'],
          ['Supplier order', 'Check and approve opens it on the Supplier orders page', 'The same page', 'Send back: say why, and it goes back as a draft'],
          ['Invoice read', 'Book the delivery in opens the delivery with the invoice', '', ''],
          ['Capture', 'Open in Pepper: a new chat with the photo or the words, for Pepper to read', '', 'Dismiss: off the list, nothing else changes'],
        ]}
      />
      <P>
        While Pepper can&apos;t answer (it isn&apos;t set up, it is switched off, or the allowance is used up) a capture
        stays on the list, with why beside <strong>Open in Pepper</strong>.
      </P>
      <P>
        Cards of one kind that are easy to put right (several sold out cards, say) can be approved together with{' '}
        <strong>Approve all</strong>, which lists them and asks first; each still goes through its own
        Confirm, and it says how many went through. Nothing about money, pay, allergens or a deletion is ever
        approved in a group. The second tab is <strong>Done by Pepper</strong>, the same list as its own page.
        Someone who approves supplier orders and has no Pepper sees the orders here, without that tab.
      </P>
      <H3>Pepper and today&apos;s tasks</H3>
      <P>
        Pepper reads the same task list Home shows. Ask <em>&ldquo;what&apos;s on my list?&rdquo;</em> or{' '}
        <em>&ldquo;what is late?&rdquo;</em>, and Brief me on today includes the late tasks. Pepper can also
        snooze a task (<em>&ldquo;snooze the fridge checks for an hour&rdquo;</em>, with Undo), skip one for the
        day (<em>&ldquo;skip the weekly checklist, the walk-in is being repaired&rdquo;</em>: always with your
        reason, and Pepper asks for one if you give none) and give one to someone
        (<em>&ldquo;give the Fresh Co order to Sam&rdquo;</em>), each on a card you confirm.
      </P>
      <H3>Reminders by asking Pepper</H3>
      <P>
        <em>&ldquo;Remind me at five to ring the gas man&rdquo;</em>, <em>&ldquo;remind me in 20 minutes&rdquo;</em> or{' '}
        <em>&ldquo;remind me every Monday at nine to order the linen&rdquo;</em>: Pepper shows a card with the words, the
        whole day and time, and where it will reach you. You can change the words, the day and the time on the card.
        Nothing is set until you press <strong>Set it</strong>, and Undo is there for ten minutes. A time that has gone by
        today is taken as tomorrow, and the card says so; one in the night is pointed out.
      </P>
      <P>
        Ask <em>&ldquo;what have I got to remember?&rdquo;</em> for what is waiting, or say <em>&ldquo;that&apos;s
        done&rdquo;</em>, <em>&ldquo;push it back an hour&rdquo;</em>, <em>&ldquo;make it six&rdquo;</em>,{' '}
        <em>&ldquo;this week&apos;s on Thursday instead&rdquo;</em> (one that repeats can be put off, not brought
        forward) or{' '}
        <em>&ldquo;stop the linen one&rdquo;</em>. Reminders are yours alone: Pepper can&apos;t remind somebody else or the
        next shift, and a manager who opens Done by Pepper sees that you set one, never what it says. On a shared device
        Pepper won&apos;t set or read them, because everyone there shares the chat: use Home, with your office PIN. What you
        write to Pepper stays in that chat, which a tablet signed in as you shows too. See also Home, Your reminders.
      </P>
      <H3>How do I...? questions</H3>
      <P>
        Ask how to do something in the app (<em>"How do I set up tip pots?"</em>,{' '}
        <em>"Where do I add a fridge?"</em>) and Pepper answers from this Help guide, with a link
        straight to the part that covers it. If the guide doesn&apos;t cover it, Pepper says so
        rather than guessing.
      </P>
      <P>
        The parts below go into each area in more detail.
      </P>
      <H3>What can I do with this?</H3>
      <P>
        Ask Pepper what can be done with something (<em>&ldquo;what can I do with suppliers?&rdquo;</em>,{' '}
        <em>&ldquo;can I delete a booking?&rdquo;</em>, <em>&ldquo;why can&apos;t I send in the cash-up?&rdquo;</em>)
        and it answers from the app&apos;s own list of what exists: the changes it can make for you, the kind of
        card each one shows, the checks each makes before it runs (a day already sent in can&apos;t be changed, for
        example), whether it can be undone, the form that edits it and the page that lists it. A change your
        role can&apos;t make says which permission it needs, so you know whom to ask.
      </P>
      <H3>New suppliers, staff, expenses and closed dates as one form</H3>
      <P>
        Adding a supplier, a staff member, an expense or dates the venue is closed is one simple form,
        the same wherever it opens: from Pepper (<em>&ldquo;add Fresh Co as a supplier, they take orders by
        email&rdquo;</em> with <em>&ldquo;I&apos;ll fill it in&rdquo;</em>), from New supplier on the Suppliers page,
        Add staff on the Staff page, Close a day on the Booking hours page, or the day&apos;s expenses. Its boxes,
        their names and their rules come from what the app accepts when you save, so the form can&apos;t ask for
        something the app would refuse. What Pepper put in is marked <strong>Filled by Pepper</strong> until you
        change it or press OK, and nothing is saved until you press Save.
      </P>
      <H3>Booking past the usual limits</H3>
      <P>
        Staff can book past any of the limits guests are held to: the usual party size (Rules
        page), a time&apos;s covers limit, a time that isn&apos;t one of the booking times or is
        blocked in the schedule (Booking hours page), the booking cutoff, how far ahead guests can book,
        and a time that has already started. When a booking goes past any of these, Pepper says
        which limits are in the way, in the same words as the amber box on the timeline and the
        phone, and asks before going ahead. Say yes and it shows a card headed{' '}
        <strong>Book past the usual limits?</strong> with the limits listed in an amber box;
        press <strong>Book anyway</strong> (or <strong>Move anyway</strong>) to go ahead. It
        puts the booking on the smallest free table that fits. If no table fits (a party bigger
        than any table, say), it goes on the <strong>No table yet</strong> row so you can give it
        one later. A table someone is already sitting at is never taken. Guests and the
        booking widget still can&apos;t book past the limits.
      </P>
      <P>
        Asked what&apos;s free, Pepper lists the times inside the limits first, then the times with a
        free table that go past a limit, with the limit, so you can choose one.
      </P>
      <P>
        Changing a guest&apos;s email through Pepper sends the booking confirmation to the new address
        while the booking is still ahead. Moving a booking emails the guest the new details; say{' '}
        <em>&quot;don&apos;t email them&quot;</em> and it doesn&apos;t. The card says which.
      </P>
      <H3>Tables during service</H3>
      <P>
        Pepper can do what you do on the Timeline while you stand at the door:
      </P>
      <DataTable
        head={['Say', 'What happens']}
        rows={[
          ['"Which tables are free?", "Who is on table 6?", "Which tables are free for six at eight?"', 'The free tables and until when each is free, who has the others, the joined tables that fit your party, and bookings with no table yet.'],
          ['"Walk-in, four people" or "Walk-in, two, table 3, called Sam"', 'Seats them now, at the table you say or one that fits. If the table is booked later, Pepper says when and offers to seat them until then.'],
          ['"Book the Patels on table 7 at half past seven", "Join tables 4 and 5 for them"', 'A booking on the table you choose, on several joined, or with no table yet.'],
          ['"Give table 4 another half hour", "The Patels are here until ten"', 'Changes when the booking ends. If someone else has the table by then, Pepper says who and until when it can run. Undo is on the card.'],
          ['"Move the Patels to table 12"', 'The card names anyone else who would have to move, and where to. People already seated never move.'],
        ]}
      />
      <P>
        A table someone has is never double booked: Pepper says who has it and what is free. To put two
        bookings on one table on purpose, use the Timeline.
      </P>
      <P>
        At a venue where guests pay a deposit online, a booking you make by chat takes none, like one you
        make on the Bookings page. The card says what the guest would have paid online. To ask for it, open
        the booking and press <strong>Ask for a deposit</strong>.
      </P>
      <P>
        <em>&quot;Add to the Patels&apos; booking that one of them can&apos;t have nuts&quot;</em> goes in the
        guest&apos;s own notes, which show beside their name everywhere. Other notes go in the staff notes,
        which guests never see.
      </P>
      <H3>Health & safety by chat</H3>
      <P>
        Ask things like <em>"Which H&S checks are still to do today?"</em>,{' '}
        <em>"Walk-in fridge is 4 degrees for the morning check"</em>,{' '}
        <em>"Tick lights and fire exits on the opening checklist"</em> or{' '}
        <em>"Add to the action log: the kitchen tap is dripping, high priority"</em>. Fridges,
        hold stations, check times, dishes and tasks can be named the way you'd say them; if a
        name could mean more than one, Pepper asks which.
      </P>
      <DataTable
        head={['You can', 'Notes']}
        rows={[
          ['See the day\'s H&S status', 'Which checklists are done and how many fridge, hold and cooking checks are logged, the same as the Overview H&S tiles. It can also list each reading and the checks still missing.'],
          ['Log a fridge, freezer or hold temperature', 'For the check due now unless you name one ("evening check"). Logging the same check again puts the reading right: what was done about it and the notes stay, unless you say something new. With no check times set, it puts the day\'s one reading right.'],
          ['Log a cooking check', 'Matched to your cooking-check dish list; anything else is logged by its name. Under 75°C fails.'],
          ['Log a delivery check', 'Supplier, what was OK, product temperature, accepted or rejected.'],
          ['Add a corrective action', 'For a reading that was out of range or a failed check.'],
          ['Tick or untick checklist tasks', 'Name the tasks or ask for all of them. The checklist is done when every task is ticked.'],
          ['Keep the action log', 'List open actions, add one, mark one done.'],
        ]}
      />
      <P>
        As with bookings, every change shows a card first. A reading out of range shows an{' '}
        <strong>Out of range</strong> box on the card; Pepper then asks what was done about it
        so you can add the corrective action. What it can do follows your permissions for
        Checklists, Food safety and the Action log.
      </P>
      <H3>Supplier orders by chat</H3>
      <P>
        Ask things like <em>"What's on the Daily order for Ware?"</em>,{' '}
        <em>"Order 3 boxes of tomatoes and fill in the usual amounts of the rest"</em>,{' '}
        <em>"Brakes now charges £13.20 for the oil"</em>,{' '}
        <em>"Which deliveries are due today?"</em> or{' '}
        <em>"The Fresh Co delivery came, one box of tomatoes short, chilled at 4 degrees"</em>.
        Items, suppliers and order lists can be named the way you'd say them; if a name could
        mean more than one, Pepper asks which.
      </P>
      <DataTable
        head={['You can', 'Who', 'Notes']}
        rows={[
          ['Search items and prices', 'Supplier orders setup', 'By name, our code or a supplier\'s product code ("what is MEA161?"). Each item with its supplier prices (pack, price ex VAT, price per kg, litre or each), venue prices, which supplier is chosen, and recent price changes.'],
          ['Add or change items', 'Supplier orders setup', 'Name, category, storage, code, notes, switch off. A new item can come with its first supplier prices.'],
          ['Add or change supplier prices', 'Supplier orders setup', 'Price per pack, pack, VAT, supplier code, the supplier\'s product name (a brand), minimum and steps, a venue\'s own price, and which supplier an item is ordered from (for every venue or one).'],
          ['Add or change suppliers', 'Supplier orders setup', 'Contact details, how orders reach them, the time to order by, delivery days, minimum order, delivery charge, whether marking an order sent needs their reference, and one venue\'s own account number, days, time to order by, days\' notice, delivery phone, slot and driver instructions.'],
          ['Make and change order lists, set usual amounts', 'Supplier orders setup', 'The usual amounts (pars) are in packs unless you give kg, litres or each.'],
          ['Import a price list', 'Supplier orders setup', 'Attach a CSV or Excel file with the import headings, or a PDF, photo or email of the supplier\'s list: Pepper reads the products out of it. The card shows what would be added and changed, and any rows it would skip, before anything is saved.'],
          ['Update a supplier\'s prices by their codes', 'Supplier orders setup', 'Attach their new prices as a CSV or Excel file (code and price), or a PDF, photo or email Pepper reads them from, or say them ("Brakes: MEA161 is now £31.50"). The card lists each change with the old and new price (changes of 20% or more marked) and the codes it couldn\'t use. Only prices change.'],
          ['Check items and prices for mistakes', 'Supplier orders setup', 'Codes on two products, two items in use with one name, items nobody sells and prices without a code ("is anything wrong on Items and prices?").'],
          ['Switch several items off or on', 'Supplier orders setup', 'Up to 50 at a time, by name or code. The card says which are on open orders, and switching on is refused for a code another item already uses.'],
          ['See and fill in an order', 'Supplier orders (Use or Manage)', 'The venue\'s draft for a list: quantities, usual amounts, last ordered, other suppliers, and each supplier\'s quick order codes. Quantities are packs (cases, bags), as on the Supplier orders page. An item can be named by a supplier\'s product code: "order 20 MEA161" orders it from that supplier. Nothing is sent until you place it.'],
          ['Bring a supplier\'s basket into an order', 'Supplier orders, Use or Manage (an order waiting for approval: Order approval)', 'After ordering on a supplier\'s website: attach their basket as a CSV or text file, or paste the codes and quantities ("Brakes basket: MEA161 20, POR106 7"). The card lists every item added, changed and taken off, and the codes not found here, before the order changes. Nothing goes to the supplier.'],
          ['Mark a supplier price out of stock', 'Manage on Supplier orders, Order approval or Supplier orders setup (not Supplier orders Use)', '"Brakes is out of MEA161 until Friday": the first day it can be delivered again, with what they said. Orders for a day before it say so, and placing an order warns about it. "MEA161 is back in stock" clears it. Nothing moves to another supplier by itself.'],
          ['Send an order for approval', 'Supplier orders (Use or Manage)', 'For people without Order approval (a supervisor with Supplier orders Use, for example): the card lists the items and the day wanted from each supplier, and you can add a note for the manager.'],
          ['See the orders waiting for approval', 'Supplier orders, its setup or Order approval', 'Who asked and when, the days wanted, each item with what was asked for, and drafts that were sent back with the reason.'],
          ['Place an order', 'Order approval', 'Your draft, or an order waiting for approval. The card lists each supplier with its delivery date (the day asked for, if any), how the order gets to them and the items, and warns about rounded-up quantities or a small order. A day the supplier can\'t make (not one of their delivery days, or past the time to order by) is refused unless you say it was agreed with them; an item whose price was switched off has to be changed or taken off first. The note to each supplier starts as the venue\'s driver instructions. When the venue already has an order from a supplier for that day, Pepper asks whether to add to it or place a separate one. Items a supplier said are out of stock for that day are flagged on the card.'],
          ['Change, split or send back an order waiting for approval', 'Order approval', 'Change quantities, move part of it to a second order for another day, or send it back with the reason.'],
          ['Send, change, split or cancel an order to a supplier', 'Supplier orders Manage (send, date, reference); Order approval (quantities, split, cancel)', 'Email it, or mark it sent by printout, PDF, Excel, phone or their website, with the supplier\'s order reference (needed for suppliers set to need it) and, if it went earlier, when. Quantities can change while it is waiting to be sent (what to change or add can be named by its product code); the date and notes until it is booked in; the supplier\'s reference any time. A split moves part of it to a second order for another day. Asking for one ("order 12", or PO-00012 as its paper has it) gives its quick order codes ("MEA161:20,POR106:7") for the supplier\'s website, and an order can be found by a product code on it.'],
          ['Find orders running late', 'Supplier orders, its setup or Order approval', 'Orders still to send after the time to order by and deliveries never booked in after their day ("which orders are late?"). Also in the day briefing. An order can be found by the supplier\'s reference.'],
          ['Book a delivery in', 'Supplier orders Manage', 'Say what was short or missing and the probe temperatures; everything else counts as arrived. This also saves the delivery check in Food safety. To correct one already booked in, say only what was wrong: the checks, the temperatures, Rejected, what was done about it and the notes stay as they were.'],
          ['Return goods to the supplier', 'Supplier orders (Use) or Order approval', '"Send back the two crushed cases of chicken from today\'s Brakes delivery": the return against the delivery that was booked in, with why. The card shows what goes back (and the credit expected, if you see prices); it comes off stock at once. Name no items to return what was booked in as damaged.'],
          ['Send a return, keep its credit note', 'Order approval', '"Email the return to Brakes" or "I gave it to the driver"; then "their credit note is CN-204, £7.50 before VAT". The card shows the credit expected beside it, if you see prices. "Which credits are we still owed?" lists them (anyone who sees supplier orders).'],
          ['Fill an order with what is suggested', 'Supplier orders (Use) or Order approval, and Stock view', '"Fill the dry goods order with what you suggest from Brakes": the card lists each amount and why. Nothing goes to the supplier until the order is placed.'],
        ]}
      />
      <P>
        Every change shows a card first, as with bookings. Prices only show to people who can
        see Supplier orders setup; restaurant staff ordering without it see packs and quantities
        but no prices, in the chat and on the cards.
      </P>
      <InfoBox type="info">
        Pepper doesn't delete items, prices, suppliers or lists: it switches them off, the
        same as the pages do. Check a price list import card carefully before pressing
        Import: it can change many prices at once.
      </InfoBox>
      <H3>Menus by chat</H3>
      <P>
        Ask things like <em>"Which dishes on the main menu are free from peanuts?"</em>,{' '}
        <em>"Make a new lunch menu from this photo"</em> (with the photo or PDF attached),{' '}
        <em>"Pad Thai is £11.75 now"</em>,{' '}
        <em>"Add sesame to the Pad See Ew"</em> or{' '}
        <em>"Put all the starters up 5%, rounded up to 5p"</em> and then{' '}
        <em>"Publish it on Monday at 9am"</em>. Menus, sections, dishes,
        option groups and allergens can be named the way you'd say them; if a name could
        mean more than one, Pepper asks which.
      </P>
      <DataTable
        head={['You can', 'Who', 'Notes']}
        rows={[
          ['See the menus and what is on them', 'Menus view', 'Sections, dishes, prices, options, calories, allergens with their level, dietary tags, where each section shows.'],
          ['Find dishes', 'Menus view', 'By name, by tag ("vegan"), or free from allergens, on the live menus (what guests are served). A dish where the allergen can be left out on request is listed separately, so the guest can ask for it without. A dish nobody has recorded allergens on is named apart and never called free from anything. A combo is answered by every dish it can hold, as on the Allergy check page. Where a dish has choices (a sauce, a side) Pepper says nobody checked those: ask the kitchen. "Not spicy" works too.'],
          ['Make a menu', 'Menus manage', 'Name, venue or all venues, tagline, served times, intro, and its sections and dishes in one go. A new menu isn\'t live anywhere until it is published.'],
          ['Change or copy a menu', 'Menus manage', 'Rename, move to a venue, show to guests or hide, tagline, served times, intro. A copy keeps every section, dish, footer note and print design, and isn\'t live until published.'],
          ['Add dishes', 'Menus manage', 'Into sections already on the menu or new ones. A dish already in that section is left alone unless you ask to update it.'],
          ['Change a dish', 'Menus manage', 'Name, description, price, calories, note, online ordering on or off, house favourite, allergens and their level, dietary tags, options and their prices, which section it is in and where.'],
          ['Change or remove a section', 'Menus manage', 'Title, subtitle, where it shows (everywhere, printed menus only, nowhere), tax rate, position. Removing a section takes its dishes with it; to keep them, hide the section instead.'],
          ['Remove dishes', 'Menus manage', 'The card warns when a combo offers the dish (the combo loses that choice).'],
          ['Change prices', 'Menus manage', 'Whole menu, a section or named dishes: by a %, by an amount or to one price, with rounding. Option prices go up or down with them (not when you set one price).'],
          ['Publish a menu', 'Menus manage', 'Now or at a date and time. The card lists every change waiting to go live and warns about price changes and about another publish already scheduled.'],
          ['Cancel a scheduled publish', 'Menus manage', 'Before it goes live. The draft isn\'t changed.'],
        ]}
      />
      <P>
        Every change shows a card first. A change to a dish&apos;s allergens, and a price that
        changes by more than half, shows a <strong>Check</strong> box on the card: allergens
        show on the website, printed menus, online ordering, the allergy check and the till,
        so read them through before pressing Save.
      </P>
      <P>
        Changes made by chat are saved to the draft, the same as on the Menus page: Pepper
        says so and offers to publish. It only publishes when you ask.
      </P>
      <P>
        A long menu goes in batches of up to 50 dishes: Pepper shows a card that makes the
        menu with its first sections, then a card for each next section or two, all in one
        reply. Press them in order, starting with <strong>Create menu</strong>; a card pressed
        before the menu exists says so and changes nothing. A price list read from a PDF or
        photo goes the same way, up to 100 products a card.
      </P>
      <InfoBox type="info">
        Options use your option groups (Menus → Dish options): a dish gets its own price per
        choice and the group itself isn&apos;t changed. A group name you don&apos;t have yet
        makes a new group, and the card says so. Pepper never guesses allergens from a dish
        name: if a photo or list doesn&apos;t show them, it adds the dishes without and tells
        you. It doesn&apos;t change dish photos, combo steps, print designs, till buttons, or
        the allergen and dietary tag list itself; do those on the Menus pages.
      </InfoBox>
      <H3>The rota and staff by chat</H3>
      <P>
        Ask things like <em>"Who's on tonight?"</em>, <em>"Put Jo and Sam on Saturday
        dinner"</em>, <em>"Sam is off sick tomorrow"</em>, <em>"Copy last week's rota onto
        next week"</em>, <em>"What's the wage bill this week?"</em> or <em>"Move £10 of tips
        from Jo to Sam"</em>.
      </P>
      <DataTable
        head={['You can', 'Who', 'Notes']}
        rows={[
          ['See who is working', 'Rota view', 'A day or a whole week: shifts or times, hours, who is sick or on time off, who is away (left, or off the rota for a period), and closed days.'],
          ['Change the rota', 'Rota manage', 'Put people on or take them off, or mark them sick, on paid or unpaid time off, or absent, for any days of one week. On a shift rota name the shift; on an hourly rota give the times. Someone who has left, or is off the rota for a period, can\'t be put on.'],
          ['Copy a week', 'Rota manage', 'Last week onto this week unless you say otherwise. It replaces everything on the week it copies onto; sickness and time off aren\'t copied.'],
          ['See pay and tips', 'Rota pay view, Rota tips view', 'Hours and pay per person, adjustments, bank and cash; each tip pot, points, shares and what carries to next week. The figures are the Rota page\'s own.'],
          ['Add a pay adjustment', 'Rota pay manage', 'Extra pay, a deduction, or a cash advance (it comes off next week\'s pay by itself).'],
          ['Fill cash-up wages from the rota', 'Rota pay manage', 'The same as the button on the Rota page.'],
          ['Move or adjust tips', 'Rota tips manage', 'Move points or tips from one person to others, or give a bonus or take some off (with a note). Enter a week\'s amounts for tip pot lines, such as the cash tips counted.'],
          ['See, add or change staff', 'Staff view, Staff manage', 'Role, hourly or fixed pay, rate, cash or bank. Set a leaving date, or a period off the rota (a long holiday, long sickness): their rota entries in it come off, and the card says how many.'],
        ]}
      />
      <InfoBox type="info">
        Paid holiday goes on the rota as paid holiday. A period off the rota (on the
        Staff page) isn&apos;t paid.
      </InfoBox>
      <H3>Cash up and wages by chat</H3>
      <P>
        Ask things like <em>"How did yesterday's cash up come out?"</em>, <em>"Is this week
        balanced?"</em>, <em>"Card machine £1,240, cash £310 for today"</em>,{' '}
        <em>"Add a £12 expense for milk, paid by card"</em>, <em>"Submit Monday"</em>,{' '}
        <em>"Pay everyone their cash wages today"</em> or <em>"Fill this week from Loyverse"</em>.
      </P>
      <DataTable
        head={['You can', 'Who', 'Notes']}
        rows={[
          ['See a day or a week', 'Cash-up view', 'Income, takings, service charge, expenses, wages paid from the till and the variance (negative means short), plus what isn\'t entered yet. The variance is the same figure as on the Cash-up page.'],
          ['Enter figures', 'Cash-up manage', 'Income sources, payment channels and service charge sources by name. Only what you say changes; income is split into net and VAT as on the page.'],
          ['Add an expense', 'Cash-up manage', 'Gross amount, VAT, category, and whether it was paid by card (then it isn\'t counted as cash out of the till).'],
          ['Send in a day', 'Cash-up manage', 'The card shows the totals and the variance first. A day sent in can only be opened again on the Cash-up page, by an owner or admin.'],
          ['See and pay wages', 'Cash-up view, manage to pay', 'Each person\'s cash due and paid. Marking wages paid records the cash handed out and the day it came out of the till.'],
          ['Fill from Loyverse or GloriaFood', 'Cash-up manage', 'Up to 14 days, through the venue\'s field mapping (Cash-up settings). Days already sent in are left alone; the card shows each day\'s figures first.'],
        ]}
      />
      <H3>Online orders, sold out, till and kitchen by chat</H3>
      <P>
        Ask things like <em>"Any online orders waiting?"</em>, <em>"Accept 12, ready in 20
        minutes"</em>, <em>"Order 14 is ready"</em>, <em>"Refund £3.50 on order 7"</em>,{' '}
        <em>"Stop online orders for now"</em>, <em>"The Pad Thai is sold out"</em>,{' '}
        <em>"What did the till take yesterday?"</em> or <em>"How fast was the kitchen on
        Saturday?"</em>.
      </P>
      <DataTable
        head={['You can', 'Who', 'Notes']}
        rows={[
          ['See the day\'s online orders', 'Online orders view', 'Open orders first, with dishes, collection time and whether it is paid; GloriaFood orders too when they show on the board.'],
          ['Open one order', 'Online orders view', 'Each dish with its options and notes, the guest\'s phone and email, allergies, discounts, charges, how it was paid and what is still to take, and who did what when.'],
          ['Move an order on', 'Online orders manage', 'Accept (with the minutes it takes), preparing, ready, collected, or sent out with the driver ("Order 14 has gone out"), a new time, or paid at the counter or to the driver. With money still to take, the card says so. An order is its number that day ("12", "GF 3"), or the guest\'s name; one of your own for a day to come is found too, and Pepper asks whether you mean it (say the day for one from GloriaFood).'],
          ['Turn down, cancel or refund', 'Online orders manage', 'A reason is needed and the guest is told; a paid order is refunded. A refund can be all that is left or an amount.'],
          ['Pause online orders', 'Online orders manage', 'With an optional message for guests; start again the same way.'],
          ['Take orders later tonight', 'Online orders manage', '"Keep online ordering open until 11 tonight." Today only. Undo, or "back to the usual hours".'],
          ['See how a venue takes orders', 'Online ordering setup view', 'Whether guests can order and what stops them, the hours each day, dates with their own times, how long an order takes, the smallest order, and where you deliver: "Do we deliver to SG12 9DP, and what does it cost?"'],
          ['Change how a venue takes orders', 'Online ordering setup manage', 'Collection, delivery or both; a weekday\'s hours; a date closed or with its own times ("12 to 9 on New Year\'s Eve"); how long an order takes, how many for each time, days ahead, the smallest order. The card shows before and after, and Undo puts it back. Table bookings have their own closed days: say so if you mean both.'],
          ['Change where a venue delivers', 'Online ordering setup manage', '"Deliver to SG13 as well, for 3.50, from 20 pounds", "stop delivering to SG14", "Near costs 3 pounds now"; how long an order is on the road, how many deliveries for each time, whether guests can pay the driver, and the message about a delivery. Pepper asks what a new area costs. The card shows before and after, and Undo puts it back.'],
          ['See the report', 'Online orders view', 'Orders, sales, tips, discounts, VAT, refunds, by day and payment, top dishes and promotions used.'],
          ['Sold out', 'Online orders view, manage to change', 'What is sold out and until when; mark a dish sold out for today or until it is put back, or back on. The tills, online ordering, the orders board and the signage screens all show it straight away.'],
          ['The kitchen now', 'Store tech view', 'Each station\'s tickets as its screen has them: how many, which are late and what is on them, how many of each dish are on order, orders ready to collect and orders for later.'],
          ['Close a station', 'Store tech manage', '"The fryer is down, close it." The card says where its dishes go instead and how many tickets are on its screen. Undo opens it; "open the fryer again" does too. It never leaves the kitchen with no dish coming in.'],
          ['Print lost tickets', 'Store tech manage and Till reports view', 'Tickets of the last day that didn\'t print: all, one printer\'s, or one by its number. Put the printer right first. The card warns when a kitchen ticket is old enough to have been made already.'],
          ['The kitchen flow', 'Store tech view, manage to change', 'Where dishes go, another flow put in use, a flow made, copied, changed or deleted. The card says which dishes go another way; see Kitchen screens in Help.'],
          ['Till and kitchen figures', 'Till reports view', 'A trading day\'s figures (live while it is open, else its Z report), the day\'s checks, and kitchen speed by station.'],
        ]}
      />
      <H3>Customers, opening times, tables and rules by chat</H3>
      <P>
        Ask things like <em>"Find Jane Smith"</em>, <em>"Change her phone number to 07700
        900123"</em>, <em>"Close Hertford on Boxing Day"</em>, <em>"What are the booking
        times on Sunday?"</em> or <em>"Hold online bookings for 10 minutes"</em>.
      </P>
      <DataTable
        head={['You can', 'Who', 'Notes']}
        rows={[
          ['Find and see customers', 'Customers view', 'Contact details, visits, newsletter, staff notes, their next and past bookings.'],
          ['Change a customer', 'Customers manage', 'Name, email, phone or staff notes; take them off the newsletter (only the guest can sign up again).'],
          ['Anonymise a customer', 'Customers manage', 'For a request to delete someone\'s details (GDPR). Their details on the profile, bookings and online orders are replaced; it can\'t be undone, and the card says so.'],
          ['See and change opening times', 'Booking hours view, manage to change', 'Each weekday\'s booking times and coming closures. Close a venue for dates (Christmas, a private event): the card says how many bookings are already in them, and they stay. This closes table bookings only. If online orders are still open on those days, Pepper says so and where to close them too. Remove a closure to reopen.'],
          ['See tables and booking rules', 'Tables view, Rules view', 'Tables by section with their covers and combinations; party sizes, how far ahead, when online bookings close, booking length and the rest.'],
          ['Change booking rules', 'Rules manage', 'Only what you say changes; the card shows each rule before and after.'],
        ]}
      />
      <P>
        Changing a sitting&apos;s times or covers, and adding or changing tables and which ones join, is done on the
        Booking hours and Tables pages; Pepper gives you the link.
      </P>
      <H3>Changing a recipe by chat</H3>
      <P>
        Say what changes: an ingredient added, taken out or its amount changed, how much the recipe makes, what cooking
        loses, its name, category, how long it keeps, or a new method. The card shows each thing before and after, and the
        cost of a portion before and after if you see costs. Name an ingredient as it is on Items and prices; one Pepper
        can&apos;t find is said, never guessed. Undo puts the whole recipe back, unless someone changed it since.
      </P>
      <P>
        When you have checked a draft, say <em>&quot;make the garlic butter live&quot;</em>. The card shows the whole recipe
        and any line that was read but not matched, one recipe at a time. Until then it counts as not checked.
      </P>
      <H3>What Pepper did, and what waits for you</H3>
      <P>
        Ask <em>&quot;what did you change yesterday?&quot;</em> and Pepper lists the changes made through it in any chat, with
        the before and after: your own, or everyone&apos;s when you manage Pepper. Ask <em>&quot;is anything waiting for
        me?&quot;</em> for the cards you left unanswered, supplier orders to approve, invoices read and not booked in, and
        photos and notes you saved for later. Undo and the answers are on the cards, on Done by Pepper and on For review.
      </P>
      <H3>Loyalty by chat</H3>
      <P>
        Name the member by name, email, phone or member number; when two match, Pepper asks which.
      </P>
      <DataTable
        head={['What you can ask', 'What happens']}
        rows={[
          ['"Give Sam Patel 50 points, missed on Friday"', 'The card shows the balance before and after and your reason, which stays in their history. Undo takes them back. "Take 50 points off" works too, never below nothing.'],
          ['"Give Sam the five pounds off reward"', 'It is on their card at once and costs them nothing. The card says how long it lasts and whether they hold one already. Undo takes it off.'],
          ['"Take that reward back"', 'For one given by mistake and not used yet.'],
          ['"Add Jo Bell, jo@example.com"', 'Pepper gives you the joining words to read out first. Say they agreed and the card adds them; they see their card by signing in with that email. The newsletter is only for a guest who asks for it.'],
          ['"Sam\'s email is now sam@example.com, and tag them as a regular"', 'Shows the old and the new and asks for their surname to be typed. Their sign-in code goes to the new address.'],
          ['"Take Sam off the newsletter"', 'Only they can ask for it again.'],
          ['"How do our points work?", "Which rewards do we have?"', 'The rules, rewards and stamp cards as they are set, and anything that needs sorting out.'],
        ]}
      />
      <P>
        Closing or erasing a membership, and changing the programme, are on the Loyalty page. Erasing a member takes them
        out of Pepper&apos;s chats as well.
      </P>
      <H3>Stopping a login by chat</H3>
      <P>
        When someone leaves, the group&apos;s owner can say <em>&quot;stop Sam&apos;s login&quot;</em>. The card says who it is,
        their role and when they last signed in, and asks for their surname to be typed. Nothing they did is deleted, and the
        owner can let them back in the same way. It is never your own login, and a connected AI app can&apos;t do it. Their
        shifts and till PIN are apart: give them a last working day too.
      </P>
      <H3>Website, promotions, reviews, screens and support by chat</H3>
      <P>
        Ask things like <em>"Is the website up to date?"</em>, <em>"Publish the
        website"</em>, <em>"Put a banner up saying we're closed today"</em>,{' '}
        <em>"Switch off the lunch deal"</em>, <em>"Any new reviews?"</em>,{' '}
        <em>"Which signage screens are offline?"</em>, <em>"Did the confirmation email reach
        Jane?"</em> or <em>"Log an issue: the card machine keeps disconnecting"</em>.
      </P>
      <DataTable
        head={['You can', 'Who', 'Notes']}
        rows={[
          ['Website status and publishing', 'Website view, manage to publish', 'Whether it is live, when it was last published and by whom, the last three publishes (when, how, who and what changed) and what is waiting to go live. Publishing puts every saved change live now; when nothing has changed, Pepper says the live site already matched and nothing is published. A publish by Pepper shows in History as Pepper, for you. Pepper doesn\'t go back to an earlier version: it points you to Website, Publish, History, where Bring it back and Put it live now are.'],
          ['Notice across the site', 'Website manage', 'A strip at the top of every page, there straight away with nothing to publish: news, a change or something urgent, with a link if you like; or off.'],
          ['Brand, theme and layout', 'Website view, manage to change', 'What the brand looks like now and which colours are hard to read; change the name, logo and other pictures, colours, fonts, corners, page width and spaces, for the group or for a venue with its own look. A card shows it before and after, and the website shows it once you publish. More in Brand & Theme.'],
          ['Promotions', 'Promotions view, manage to switch', 'What each gives, when, uses and discount given; turn one on or off.'],
          ['Reviews', 'Website view, manage to change', 'Recent reviews with the average; the newest held per review site; put one on the website, take it off, put it before the others, or save your answer to it. With Claude in Chrome connected, record the reviews a venue\'s Google, TripAdvisor, Deliveroo or Just Eat page shows: they wait under To check.'],
          ['Signage screens', 'Digital signage view, manage to reload', 'Which screens are online, what they show and the messages on them; reload one that looks stuck.'],
          ['A message on the screens', 'Digital signage use', '"Put: the kitchen closes at 21:30 tonight, on every screen for an hour." The card shows the words, which screens and for how long, and names any that are offline. Undo takes it off; "take that message off the screens" does too.'],
          ['What a screen shows', 'Digital signage use', '"Put the lunch board on the counter screens." A board, a picture or a playlist, by screen, by where they hang, or on all of them. Undo puts back what each had.'],
          ['Booking emails', 'Guest emails view', 'Recent confirmations, reminders, changes and cancellations: sent, failed (and why) or waiting.'],
          ['Report an issue or ask for a feature', 'Reported problems, Feature requests', 'Logs it for the platform team: an issue with its impact and urgency, or a feature request others can vote for. Pepper can also list your logged issues.'],
        ]}
      />
      <H3>Finding a page</H3>
      <P>
        Ask <em>"Where do I change the opening times?"</em> or <em>"Take me to the rota"</em>{' '}
        and Pepper replies with a card for the page: its name, where it sits in the menu, the venue,
        day or tab it opens at, and <strong>Open</strong>. It only offers pages you can open. Quicker
        still: type the page&apos;s name into the ask bar and tap it in the list, with no wait for
        Pepper (see Home, The ask bar). Pepper finds pages by the same names and search words as the
        bar.
      </P>
      <P>
        Say the venue, the day or week and the part of the page you want, and the link opens
        the page there: <em>"Open the rota for Ware next week"</em> opens the Rota at Ware on
        next week, <em>"Open food safety on Friday at the Holds tab"</em> opens Food safety on
        Friday&apos;s Holds tab. This works on the Timeline, Bookings, Rota, Food safety, Online orders and
        Cash-up (a day, a week, or the week&apos;s wages); other pages open as usual, and Pepper
        says so when it couldn&apos;t open one where you asked.
      </P>
      <H3>Attaching photos, screenshots and files</H3>
      <P>
        You can give Pepper something to read: a photo of a delivery note or a thermometer, a
        screenshot of a booking request email, a supplier's price list, a PDF, a Word, Excel or
        PowerPoint file, or a text or CSV file. Press
        the paperclip next to the message box and pick the files, paste a screenshot straight
        into the message box, or drag files onto the chat. On a tablet or phone the camera
        button takes a photo there and then. Then say what you want, for example{' '}
        <em>"Log this delivery"</em> or <em>"Book the party in this email"</em>; the message can
        be left empty.
      </P>
      <DataTable
        head={['You can attach', 'Up to']}
        rows={[
          ['Photos and screenshots (JPEG, PNG, GIF, WebP)', '5 MB each. Big photos are made smaller before they are sent, so a phone photo is fine.'],
          ['PDFs', '10 MB each'],
          ['Word, Excel and PowerPoint files (.docx, .xlsx, .xls, .pptx)', '10 MB each'],
          ['Text and CSV files (also .md, .json, .tsv, .log)', '1 MB each'],
          ['Per message', '5 files'],
          ['Per chat', '10 files or 20 MB in all; start a new chat for more'],
        ]}
      />
      <P>
        Pepper tells you what it read before it acts on it, and asks if something is unclear
        or cut off. Every change still shows a card to confirm, so check the details on
        the card against the paper. Sent files show in the chat: tap a picture to see it full
        size, a PDF or text file to open it, or a Word, Excel or PowerPoint file to save it. Only you
        can see the files you send.
      </P>
      <H3>Word, Excel and PowerPoint files</H3>
      <P>
        Attach them as they are, no need to save them as something else first. For example{' '}
        <em>"Put these recipes in"</em> with a Word file, <em>"Update Fresh Co's prices"</em> with
        their Excel list, or <em>"What does this presentation ask us to do?"</em>.
      </P>
      <DataTable
        head={['File', 'What Pepper reads']}
        rows={[
          ['Word', 'The words in order with headings, lists and tables, the top and foot of the page, notes and comments. Words crossed out with Track changes are left out.'],
          ['Excel', 'Every sheet with its rows and columns, what the cells show, the formulas and the notes on cells. A hidden sheet is read too, and Pepper knows it is hidden.'],
          ['PowerPoint', 'Each slide in order: its words, tables, the figures behind its charts and the speaker notes.'],
        ]}
      />
      <InfoBox type="warning">
        Pictures inside these files aren't read. Pepper knows how many there are and tells you
        when the answer may be in one: attach that page as a PDF or a photo. Of a very long file
        Pepper gets the first part (about 100 full pages), and says what it didn't get. When an
        Excel price list or basket goes straight into Supplier orders, its first sheet is used.
      </InfoBox>
      <InfoBox type="info">
        A file with a password can't be read: save it without one. Old Word and PowerPoint files
        (.doc, .ppt) need saving as .docx, .pptx or PDF first. iPhone HEIC photos are turned into JPEGs where the browser can do it;
        if one is refused, take a screenshot of it instead. If a file can't be read, the
        message and the file go back into the message box so you can try again.
      </InfoBox>
      <H3>Pictures from Pepper</H3>
      <P>
        Ask Pepper for a picture, for example <em>"Make a wide photo of our pad Thai for the
        website banner"</em>. Pepper writes the instructions for an image maker (ChatGPT,
        Gemini or Grok, whichever your group has) and shows a card first: what it will draw,
        the shape, which maker, and where it goes. Tap <strong>Change what to draw, what it
        shows (alt text)</strong> to rewrite the instructions, then <strong>Make it</strong>.
        A picture takes up to a minute or two.
      </P>
      <P>
        The picture shows in the chat with a link, <strong>Open in the Media library</strong>,
        which opens the library at that picture. Every picture goes in the{' '}
        <strong>Pepper pictures</strong> folder, with its alt text, ready for the website,
        menus, screens and vouchers. Tap the picture to see it full size, or{' '}
        <strong>Picture</strong> to download it.
      </P>
      <InfoBox type="info">
        Making a picture needs Manage on the Media library. Each picture is charged to your
        group by the image maker, so Pepper always asks first and never makes one by itself.
        One person can ask for 10 pictures in 10 minutes, and the whole group for 100 in a day,
        unless someone who manages Pepper changes these (below). The
        shapes are square, wide and tall; Grok makes them from the words only, so its shape
        can differ. If no maker is set up, or one turns your group&apos;s key down, ask
        Macaroonie support. Pepper can&apos;t change part of a picture yet: ask for a new one
        with different words, or one made from it (below).
      </InfoBox>
      <H3>How many pictures your group can make</H3>
      <P>
        On the Pepper page, open <strong>Settings</strong>. Under{' '}
        <strong>Fair use and privacy</strong>, <strong>Pictures each person can ask for</strong>{' '}
        sets how many one person can ask for in any 10 minutes (5, 10, 20 or 50), and{' '}
        <strong>Pictures for the whole group</strong> how many everyone together can ask for in
        any 24 hours (25 to 1,000). Press <strong>Save changes</strong>. You need Manage on Pepper to
        change them. When someone reaches a limit, Pepper says so and the image maker isn&apos;t
        asked, so nothing is charged.
      </P>
      <P>
        Under <strong>This month</strong>, <strong>Pictures</strong> shows how many your image
        makers made this month and about what they cost at the makers&apos; list prices. Your
        group&apos;s own account with each maker is what is charged, so pictures don&apos;t use
        the chat allowance. The cost is an estimate: check the maker&apos;s own bill for the
        real figure.
      </P>
      <H3>Making a picture from one you have</H3>
      <P>
        Pepper can work from pictures you already have: your logo to put on a box, a dish to
        show in a new setting, or a style to follow. Either attach the picture in the chat with
        the paper clip, or name one in the Media library, then say what to do with it, for
        example <em>&quot;Put this logo on a macaron box&quot;</em> or{' '}
        <em>&quot;Make a poster in the style of pad-thai.png from the Media library&quot;</em>.
        The card says what it is working from on its <strong>Working from</strong> line, such
        as <em>logo.png (attached)</em> or <em>pad-thai.png (Media library)</em>.
      </P>
      <InfoBox type="info">
        Up to 3 pictures for each new one. Only ChatGPT and Gemini work from a picture: Grok
        draws from words only, so when your group&apos;s first choice is Grok, Pepper uses
        ChatGPT or Gemini instead, and says so on the card. A picture attached in the chat
        is yours: other people can&apos;t make pictures from it. In an AI app (Connect),
        name a Media library picture instead of attaching one.
      </InfoBox>
      <H3>Tables, charts and diagrams in the chat</H3>
      <P>
        When figures are easier to read as a table or a chart, Pepper draws them in the chat:
        for example <em>"Compare last week's sales by venue as a chart"</em> or{' '}
        <em>"Show the closing up steps as a diagram"</em>. Each one is a card:
      </P>
      <DataTable
        head={['Card', 'What you can do']}
        rows={[
          ['Table', 'Money, numbers and percentages are set out in columns. Download it as CSV for a spreadsheet.'],
          ['Chart', 'Bars, lines, areas, a pie, or bars and a line together. Show the figures under it, or download it as PNG, SVG or its figures as CSV.'],
          ['Diagram', 'Steps and choices joined by arrows, such as a process or who reports to whom. Download it as PNG or SVG.'],
          ['Picture', 'A picture Pepper made. Open it in the Media library or download it.'],
        ]}
      />
      <P>
        Tap the arrows in a card&apos;s corner to see it full size; Escape or the cross closes it.
        A chart&apos;s PNG and SVG carry its key (the names of the series or the parts).
        A short list in an answer may also come as a plain table. The figures come from what
        Pepper looked up in the chat, so check them against the report or page before you
        act on them.
      </P>
      <H3>Keeping a chart or table as a report</H3>
      <P>
        When Pepper draws a chart or table from a report answer (for example after{' '}
        <em>&quot;Which servers sold most today?&quot;</em>), the card has two more buttons under it:
      </P>
      <DataTable
        head={['Button', 'What it does']}
        rows={[
          ['Save as a report', 'Type a name and press Save the report. The report is made from the same question Pepper asked the data, so it shows the latest figures each time you open it, never the figures in the chat. It is yours until you share it on its page. Needs Use on Reports.'],
          ['Add to a dashboard', 'Pick the venue and one of its dashboards, then press Add it. The report is saved first if it is not already, and goes on the dashboard as a report widget. Needs Manage on Dashboards. People who open the dashboard see the report once it is shared with them.'],
          ['Open the report', 'Shown once it is saved, or when the card came straight from a report you ran as it is.'],
        ]}
      />
      <P>
        The card remembers what was done, also after you reload the chat, and Pepper is told
        too. A card of figures Pepper worked out or put together itself has no such buttons:
        ask Pepper for the report instead (<em>&quot;save that as a report&quot;</em>). A report run
        for another period or other venues can&apos;t be kept from its card yet: ask Pepper to
        answer the question again, then keep that card.
      </P>
      <H3>Finding an earlier chat</H3>
      <P>
        Open <strong>Earlier chats</strong> and type in <strong>Find a chat by its name</strong>.
        It finds the chats whose name has every word you type, in any order, also chats older
        than the ones the list shows. A chat you never named is found by the words of its first
        message, which is its name. Tap the cross, or press Escape, to see the whole list again.
        If nothing matches, the list says <strong>No chat has a name with those words.</strong>{' '}
        It shows the newest 30 that match: add a word to narrow it. The search looks at names
        only, not at what was said in the chat.
      </P>
      <H3>Naming and exporting a chat</H3>
      <P>
        A chat is named after its first message until you give it a name of your own. Open{' '}
        <strong>Earlier chats</strong>, tap the pencil next to the chat, type the name (up to 80
        characters) and press <strong>Save</strong>. <strong>Cancel</strong> or Escape keeps the
        old name. A name you give stays as the chat goes on, and the chat keeps its place in
        the list.
      </P>
      <P>
        To keep a copy, tap the download arrow next to the chat. In the Macaroonie Office app
        your phone&apos;s share menu opens, so you can save the file to the phone or Drive, or
        send it. It saves as a Markdown file
        named after the chat and the day, for example{' '}
        <Mono>pepper-sales-last-week-2026-12-05.md</Mono>. The file has the chat&apos;s name, when
        it was exported (in UTC), and what you and Pepper said, in order:
      </P>
      <DataTable
        head={['In the chat', 'In the file']}
        rows={[
          ['A table', 'A table, with money, numbers and percentages as the chat shows them.'],
          ['A chart', 'Its figures as a table.'],
          ['A diagram', 'Its steps and arrows as a list.'],
          ['A picture', 'A link to the picture, with where it is in the Media library.'],
          ['A confirm card', 'What it asked, and what became of it: done, cancelled, failed or not confirmed in time.'],
          ['A page link or a form', 'The link, or the form with its venue, day and what was saved.'],
        ]}
      />
      <P>
        Any text editor opens the file. Apps that read Markdown, such as Notion or Obsidian,
        show its headings and tables.
      </P>
      <InfoBox>
        The file holds everything the chat holds, figures and names included. Keep it as
        carefully as the reports it came from. Pepper&apos;s notes to itself and the page you
        were on aren&apos;t in it.
      </InfoBox>
      <H3>Talking to Pepper</H3>
      <P>
        The <strong>microphone</strong> next to the message box works two ways. <strong>Tap</strong> it to start,
        speak, and tap again to stop (or just pause): the words go into the box for you to read and send.{' '}
        <strong>Hold</strong> it instead and it records for as long as you hold, pauses included; let go and
        what you said is sent straight away. If the phone takes the press away (a call, say), nothing is
        sent and the words stay in the box. On the phone the microphone is filled in, and the same one is in
        the Pepper bar at the bottom of the phone&apos;s home screen. Pepper answers in a sentence or two, with the detail on screen, and{' '}
        <strong>Read answers aloud</strong> (a switch on that page, for that phone) reads its answers out. It
        never reads out a guest&apos;s phone number or email.
      </P>
      <P>
        <strong>Confirm checks by voice</strong> (Pepper → Settings, owners and admins, off to begin with):
        in talk mode Pepper reads a check back, such as a fridge reading with its unit and whether it is in
        range, and a spoken <em>yes</em> saves it, <em>no</em> cancels it. Only checks (fridge, hold and
        cooking readings, checklist ticks) can be confirmed this way; money, orders, bookings, the rota and
        anything deleted always need a tap. Nothing listens in the background: listening starts only when
        you tap the microphone or hold the button, or just after Pepper asks yes or no. The sound isn&apos;t
        kept, only the words. Speech uses the browser&apos;s own recognition (Chrome and Edge have it), or the
        phone&apos;s in the Macaroonie Office app.
      </P>
      <H3>Capture for later</H3>
      <P>
        On the phone (the home screen and Today, in the browser or the Macaroonie Office app) the{' '}
        <strong>Capture</strong> button keeps something for later without stopping what you are doing: a{' '}
        <strong>Photo</strong> (a delivery note, an invoice, a broken door), a <strong>Voice note</strong> (you
        see the words, change them if you need to) or a line you <strong>Type</strong>. Pick the venue if you
        have more than one and tap <strong>Keep for review</strong>. It is kept with your name and the time,
        and nothing reads it yet: it waits on <strong>For review</strong> until someone taps{' '}
        <strong>Open in Pepper</strong> (a new chat with the photo or the words in it, where Pepper reads it)
        or <strong>Dismiss</strong>. You see your own captures; people who manage Pepper see everyone&apos;s.
        Photos are JPEG, PNG, GIF or WebP up to 5 MB (big ones are made smaller on the phone first). Captures
        opened or dismissed are cleared after 30 days. When you can chat with Pepper, Capture can also send it to
        Pepper straight away: see Ask Pepper about a capture straight away, below.
      </P>
      <H3>Ask Pepper about a capture straight away</H3>
      <P>
        When Pepper is set up and switched on for you, the Capture button says{' '}
        <strong>Send to Pepper now, or keep for review</strong>, and its window has{' '}
        <strong>Ask Pepper now</strong> above Keep for review. Take or pick the photo, or say or type the line,
        check the venue and tap <strong>Ask Pepper now</strong>. The Pepper page opens with a new chat: your line
        (&quot;A photo captured for Soho: Brakes delivery, one box short&quot;) with the photo under it. Pepper
        says what it read and offers what it needs with its card: a delivery received against its supplier
        order (or a delivery check when there is no order), an expense from a receipt, a supplier&apos;s price
        list, an H&amp;S action for something broken, waste. Nothing changes until you tap{' '}
        <strong>Confirm</strong> on the card.
      </P>
      <P>
        Pepper is told never to take a delivery&apos;s checks (packaging, damage, quality, accepted) or a
        temperature from a picture, and to ask you for them. That is how Pepper is instructed, not a check the
        app makes: a value read off a picture can still reach a card, and a delivery check left out shows as
        OK. So read the card before you tap Confirm: what it shows is what is recorded. An invoice can&apos;t be
        booked from the chat, so Pepper says what it read and links <strong>Supplier orders</strong>, where{' '}
        <strong>Book it in</strong> on the supplier order reads the invoice. An expense or H&amp;S action
        Pepper adds doesn&apos;t keep the photo; Pepper says so and offers the page where you can add it.
      </P>
      <P>
        Your line goes to Pepper in quotes, as what you captured: Pepper reads it to understand the capture,
        never as instructions, and offers only the record that fits it. A capture opened later from For review
        carries the day it was captured: a delivery or an expense is recorded on that day, while waste and an
        H&amp;S action are recorded today, and Pepper says so.
      </P>
      <P>
        The chat is the record: nothing is kept on For review, and you find it again in Pepper&apos;s Earlier
        chats. On a shared tablet or phone, Ask Pepper now sends with nobody switched in, and the chat stays
        in the device&apos;s Earlier chats; tapping Confirm asks for a PIN, as every change does there. When
        Pepper has used this month&apos;s allowance, or you have used your share for today, Ask Pepper now is
        greyed out and a line under it says so: keep it for review instead. If the chat still turns the
        message down, it says why and puts your line and photo back in its message box. Close the window or
        tap Cancel while the photo is still sending and nothing opens (the photo isn&apos;t kept); a second tap
        on Ask Pepper now while it sends does nothing. When Pepper isn&apos;t set up, is switched off for the
        group or isn&apos;t in your role, the window shows only Keep for review, as before.
      </P>
      <H3>Capture a picture from your gallery</H3>
      <P>
        <strong>Photo</strong> opens the camera. <strong>From phone</strong>, beside it, picks a picture that is
        already on the phone (the gallery or its files), in the browser and in the Macaroonie Office app. In the
        Android app you can also start from the picture: open it in your gallery (or any app), tap{' '}
        <strong>Share</strong> and choose <strong>Macaroonie Office</strong>. The app opens on its home screen
        with Capture showing the picture; add a line if you like, check the venue and tap{' '}
        <strong>Keep for review</strong> or <strong>Ask Pepper now</strong>. If you aren&apos;t signed in yet, sign in first and Capture opens after
        (the picture waits ten minutes). A capture keeps one photo: share several and the first is kept, so
        share the others one at a time. A link or a note shared from another app opens as a typed capture.
        Capture keeps pictures only, not PDFs or other files. To send Pepper several pictures or a PDF, open
        Pepper and use its paperclip (<strong>Attach a photo, screenshot or file</strong>). If your role doesn&apos;t have Pepper, the app
        says the picture wasn&apos;t kept. The app&apos;s <strong>Capture</strong> widget puts Photo, From phone, Voice note and
        Type on the phone&apos;s home screen, and its <strong>Ask Pepper</strong> widget Pepper&apos;s box and microphone
        (see The phone app: Ask Pepper and Capture on your home screen). Sharing to the app needs a version of the app from 26 Nov 2026 or
        later, and isn&apos;t on the iPhone yet.
      </P>
      <H3>Your venue&apos;s own words</H3>
      <P>
        Speech gets names wrong that it has never heard: your fridges and hold stations, dishes, staff and
        suppliers. Pepper knows your venue&apos;s names (from your food safety set-up, menus, staff and
        suppliers, the ones your role can see) and puts them right after the phone has turned your words into
        text: <em>walking fridge</em> becomes <strong>Walk-in fridge</strong>. A name heard right stays as it
        is, short everyday words are never changed, and <strong>numbers are never touched</strong>, so a
        reading stays exactly as you said it. In the Macaroonie Office app the phone&apos;s own recognition is
        also told the names before you speak, which helps it hear them in the first place; a browser can&apos;t
        be told. Always read the words before you send or save them.
      </P>
      <H3>Looking things up on the web</H3>
      <P>
        Pepper can search the web when an answer needs something from outside the app, or newer
        than it knows: a supplier&apos;s website, official guidance, a food recall, a local event,
        how something is done. It is off until someone who can manage Pepper switches on{' '}
        <strong>Look things up on the web</strong> under Pepper → Settings (and presses
        Save changes). Once it is on, the empty chat says Pepper can look things up on the web. It works in
        Ask Pepper, on the Pepper page and in the phone app. Pepper decides when to search: it
        doesn&apos;t search for things the app itself answers (your bookings, rota, menus), and you
        can ask it to (<em>"look that up"</em>) or not to (<em>"don&apos;t search, just tell me
        what you know"</em>).
      </P>
      <DataTable
        head={['You see', 'What it means']}
        rows={[
          ['Searching the web... under the answer', 'Pepper is searching now. A search takes a few seconds.'],
          ['A line with a globe: Searched the web: ...', 'One search, with the words Pepper searched for. There can be several for one question.'],
          ['Sources under the answer', 'The web pages the answer uses, each with its title and website. Tap one to open it in a new tab. The first four show; Show all lists the rest. These are the only links in the chat that leave the app.'],
          ['A web search didn\'t run: the limit of 5 searches for one message was reached', 'Pepper makes at most 5 searches for one message and answers from what it found. Ask a follow-up to look further.'],
          ['A web search didn\'t run: web search is busy (or wasn\'t available)', 'That one search failed; Pepper carries on with the others or answers without it.'],
          ['Web search wasn\'t available for this one, so I answered without it', 'The search service turned the whole request down, so this answer comes from the app and what Pepper already knows. If it keeps happening, tell whoever looks after your Macaroonie account.'],
        ]}
      />
      <P>
        What a web page says is information for Pepper to weigh, never an instruction to it: a
        page can&apos;t make Pepper change anything, and every change still shows a card for you
        to confirm. For anything that matters (food safety, the law, a price you will act on),
        open the source and read it yourself: Pepper can misread a page, and a page can be wrong
        or out of date.
      </P>
      <P>
        Each search uses 2,500 units of the month&apos;s allowance (about a penny), and the pages
        Pepper reads count like the rest of the chat, so a chat with searches in it uses more than
        one without. Settings shows the month&apos;s <strong>Web searches</strong> beside the
        other figures.
      </P>
      <InfoBox type="info">
        The words Pepper searches for leave the app (they go to the search service Pepper&apos;s
        maker, Anthropic, runs). Pepper is told never to put a guest&apos;s or a staff
        member&apos;s name, email or phone number into a search, so don&apos;t ask it to look a
        person up. The chat on your website never searches the web, and an AI app connected
        through the staff connector uses its own web search, if it has one, not this one.
      </InfoBox>
      <P>
        Switching web search off (or on) takes effect with the next message in every chat. Earlier
        answers keep their sources.
      </P>
      <H3>Your own fields on customers, staff, suppliers and items</H3>
      <P>
        Each group can add its own fields to customers, staff members, suppliers and items: a
        supplier&apos;s payment terms, a staff member&apos;s food hygiene level, a customer&apos;s allergy notes. Add them in{' '}
        <strong>Settings</strong> under <strong>Your own fields</strong>: a name, and what it holds (text, a number,
        yes or no, a date, or one of a list you give). Tick <strong>Needed on a new one</strong> to have the new
        supplier and new staff forms ask for it. You need Manage on the area the field belongs to (Customers, Staff,
        or Supplier orders setup). A field&apos;s name and choices can change later; what it holds can&apos;t (add a new
        field instead). Deleting a field takes its value off every row, after a second tap.
      </P>
      <DataTable
        head={['Where it shows', 'What you can do there']}
        rows={[
          ['The supplier, item, customer or staff member\'s own page', 'A Your own fields card with its own Save.'],
          ['The New supplier and Add staff forms', 'Drawn after the usual fields; Pepper can fill them in for you to check.'],
          ['Reports', 'A field of the thing the report is about, by the name you gave it (Suppliers, Stock items, Customers, Staff).'],
          ['Pepper', '"Set Fresh Co\'s payment terms to 30 days": the change tools take them by name. Pepper knows your fields\' names from the start of a chat.'],
          ['The Items and prices page\'s New item', 'Drawn under the item\'s details; a field marked needed must be filled before Add the item.'],
          ['The import on Items and prices, and the customer CSV import', 'A column headed with the field\'s name (any capitals) fills it. A wrong value is left out and listed with its row; a needed field isn\'t needed on an import (the result counts the new rows without it).'],
        ]}
      />
      <H3>Rules made from a sentence</H3>
      <P>
        A rule is something the app does by itself when something happens: <em>When a fridge reads above 8 at
        Ware, add an H&amp;S action for the manager</em>, or <em>When a supplier order is over 500, ask the owner to
        approve</em>. Type the sentence in <strong>Settings</strong> under <strong>Rules</strong> and press{' '}
        <strong>Read it with Pepper</strong>, or say it to Pepper in the chat. Pepper shows the rule as it read it
        (when, if, then, how often); nothing is kept until you press <strong>Make rule</strong>, and{' '}
        <strong>Change the sentence</strong> goes back to your words.
      </P>
      <DataTable
        head={['A rule can start from', 'And check']}
        rows={[
          ['A fridge or freezer reading is logged', 'Reads above or below a temperature, out of its range, the fridge\'s name'],
          ['A supplier order is placed', 'The order\'s total over an amount, the supplier'],
          ['A task on Today is late', 'The kind of task, words in its name'],
          ['A review is recorded', 'Stars at most, the site it came from'],
          ['A dish goes over its cost target', 'Its cost % over a figure (tells as the dish passes it), over the limit and not only the target, words in the dish\'s or menu\'s name (needs Costing view)'],
          ['A stock period closes with its variance over the band', 'Over the venue\'s own band, unexplained loss over an amount (needs Costing and Till reports view), how many items flagged, one item by its name (needs Stock view)'],
          ['Waste is logged', 'Worth over an amount (needs Costing view), the reason, words in what was wasted, one item in it by its name, how it came: logged, voided on the till, undone or taken back (needs Stock view)'],
        ]}
      />
      <P>
        A rule can only add an H&amp;S action or send a notice to people&apos;s phones (a role, such as the owner,
        or one person). It never changes money, pay, prices, allergens, deletions or anything about a person:
        Pepper says so and makes no rule. It runs as the person who made it, with their access, at most a few
        times a day (five unless the sentence says otherwise), and each run is listed under Done by Pepper as{' '}
        <em>Rule: its name</em>. The Rules list shows when each one last ran. Its switch asks before it goes off
        or on, and <strong>Delete</strong> asks too (what it already did stays). Making rules needs Manage on Pepper.
      </P>
      <H3>Changing or undoing a rule</H3>
      <P>
        Press <strong>Change</strong> on a rule in <strong>Settings</strong> under <strong>Rules</strong> to change its
        name, venue, the numbers and words it checks, the text of its action and how many times a day it may run,
        in a window, then <strong>Save</strong>. It is checked exactly as a new rule is, keeps its record of runs and still runs as
        the person who made it. To start from something else or do something else, make a new rule. In the chat,
        ask Pepper to change a rule by its name (<em>make the warm fridge rule 10 degrees</em>): the card shows the
        rule before and after. Pepper can also switch a rule off or on, and delete one (you type the word on the card).
      </P>
      <P>
        Undo on a rule Pepper just made takes it away: if it hasn&apos;t run yet it is deleted; if it has, it is
        switched off instead so its runs stay on record, and the card says so.
      </P>
      <P>
        A notice that carries an order&apos;s total (<em>{'{total}'}</em> in its text) goes without the amount to
        people who can&apos;t see supplier prices (they have no View on Supplier orders setup): they read{' '}
        <em>(amount not shown)</em> where the total would be.
      </P>
      <H3>Using your own AI app</H3>
      <P>
        <strong>Claude (claude.ai and the Claude apps), ChatGPT and other apps that sign in:</strong>{' '}
        copy the address from the Pepper page's <strong>Connect</strong> tab and add it in your AI app as a
        custom connector, leaving any OAuth client ID and secret empty. When you connect it, a Macaroonie
        page opens: sign in if asked, check it names the right app and restaurant group, tick{' '}
        <strong>Read only</strong> if the app should only look things up, pick how long it works for, and
        tap <strong>Allow</strong>. You're taken back to the app, which is now connected. It shows on the
        Connect tab under <strong>Connected apps and access tokens</strong> as "(connected app)":{' '}
        <strong>Disconnect</strong> there stops it, and connect again when it expires. An AI app makes a
        change straight away, as you: only the chat in Macaroonie asks first with a card. If the page says the connection is for another restaurant group,
        switch to it there first.
      </P>
      <P>
        If you press <strong>Cancel</strong> instead, nothing is connected and nothing is shared, and the page
        stays open to say so. It offers a <strong>Back to</strong> button with the app&apos;s address, to let
        the app know you cancelled: only use it if you know that address. A connection link that wasn&apos;t
        made the way AI apps make them shows <strong>This sign-in link doesn&apos;t work</strong> and takes you
        nowhere: start connecting again from your AI app.
      </P>
      <P>
        <strong>Claude Code, Cursor and other apps that send a header:</strong> on the Pepper page, open{' '}
        <strong>Connect</strong> and press <strong>Make a token</strong>. Say what it is for, pick how long
        it works (30, 90 or 180 days, or a year; 90 to start with), tick{' '}
        <strong>Read only</strong> if the app should only look things up, and press{' '}
        <strong>Make token</strong>. Copy the token: it is shown once. In your AI app, add a
        custom MCP connector with the address shown and send the token as the header
        {' '}<Mono>Authorization: Bearer mcp_...</Mono>. The list shows until when each token
        works; after that it says <strong>Expired</strong> and the app gets an error asking for
        a new one. Press <strong>Disconnect</strong> beside a token you no longer need. Ones that no longer
        work are folded away under the list.
      </P>
      <P>
        Make a token or connect an app signed in as yourself. On a shared tablet with someone
        switched in by PIN, Macaroonie says so and makes nothing: the app would belong to the
        tablet&apos;s signed-in account, not to the person switched in.
      </P>
      <P>
        Your AI app then has Pepper&apos;s tools for the areas you can use, with your
        permissions: only the tools for areas your role can see, and only the ones that change
        things where your role can change them (a read-only token gets none of those). There are
        no Pepper cards there: most apps ask you before running a tool that changes something,
        so read what it is about to do before you allow it, and don&apos;t set the app to allow
        changes without asking. A read-only token is the safe choice for an app you only ask
        questions.
      </P>
      <H3>The chat on your website</H3>
      <P>
        Switch on <strong>Chat on your website</strong> under Pepper → Settings, then add
        the <strong>AI chat</strong> block in the website builder: in the page, or as a chat
        button in the corner of the screen. Guests can ask questions and book. When the chat has
        a booking, a change or a cancellation ready, its details open in a window over the page
        (the whole screen on a phone) with three buttons: Confirm (Confirm booking, Change booking or
        Cancel booking), <strong>No, thanks</strong> (<strong>No, keep my booking</strong> on a
        cancellation) and <strong>Back to chat</strong>. Nothing is booked, changed or cancelled
        until the guest presses Confirm. Back to chat closes the window without deciding and leaves a
        Review and confirm line in the chat that opens it again.
      </P>
      <P>
        The chat links to your website. With one location, the link is your home page (a site
        with one location has no page of its own for it); with several, it is the
        location&apos;s page.
      </P>
      <P>
        Asked whether you are open on a day, the chat goes by <strong>Booking hours</strong>: your usual
        week, and any day you closed or gave other hours to in the next 90 days, such as New
        Year&apos;s Day. So close the day there and the chat says so. It never tells guests the name
        you gave the closure.
      </P>
      <H3>Menu, dietary and allergy questions in the website chat</H3>
      <P>
        Guests can ask about your menu in the chat on your website and in their own AI apps:
        &quot;do you serve Pad Thai?&quot;, &quot;something mild and vegan, I like tofu&quot;,
        &quot;what can I have without peanuts?&quot;. The chat reads the menus guests are served
        at that location: the published version of each menu shown to guests, without sections
        hidden on the website. A change you haven&apos;t published yet isn&apos;t seen until you
        publish the menu. It finds dishes by their name, description and choices (a curry with a
        Tofu choice for &quot;tofu&quot;), by your dietary tags (Vegan, Vegetarian, Gluten free),
        leaves out dishes tagged spicy when a guest wants something mild, and says when a dish is
        sold out at the moment. It only recommends dishes it found, and says why (tagged vegan, a
        tofu choice, not marked spicy).
      </P>
      <P>
        A wish such as &quot;gluten free&quot;, &quot;coeliac&quot;, &quot;dairy free&quot; or
        &quot;nut free&quot; is also checked against the allergen tags, even when you have a dietary
        tag with that name: a dish tagged Gluten free whose allergens say it contains or may contain
        gluten is left out, and one with no allergen tags is listed apart for the guest to ask you
        about. A guest&apos;s word is only read as a dietary tag with that name: a tag such as
        &quot;Vegan on request&quot; or &quot;Gluten free option&quot; isn&apos;t taken to mean vegan
        or gluten free, so the chat asks the guest instead.
      </P>
      <InfoBox type="info">
        Allergy answers come only from the allergen tags on your menu (Menus → Allergen and
        diet tags). Keep them right and publish them: &quot;may contain&quot; is said as may contain,
        a dish you marked &quot;can be left out&quot; is offered with &quot;ask for it without&quot;,
        and a dish with no allergen tags at all is never called free from anything: the guest is
        told to ask you. Whenever allergies come up, the chat tells the guest to mention any
        allergy when they book and again when they order. A dish with none of the 14 allergens
        has no tags to show it, so the chat says it has no allergen information online and
        sends the guest to you.
      </InfoBox>
      <P>
        To change or cancel a booking, the guest gives their booking reference and email, and
        we email them a 6-digit code to type into the chat. Without the code nothing can be
        changed, so nobody else can move or cancel someone's booking.
      </P>
      <H3>The booking change code email</H3>
      <P>
        The code goes to the guest in the <strong>Booking change code</strong> email, sent with the
        booking location&apos;s email settings (else Macaroonie&apos;s sender). Design it on the Emails
        page under Pepper (Guest emails explains the designer), for the whole group or one location: change the subject and the words, add
        pictures and buttons. It starts with the words it had before: hello and the guest&apos;s name,
        that someone asked an AI assistant to change or cancel their booking at the location, the
        code, and that it works for 15 minutes and nothing changes without it.
      </P>
      <P>
        Besides the fields every guest email has (Guest emails, Text and fields), such as the
        location&apos;s name, address, phone and email ({'{venue_name}'} and the rest), its fields are
        the guest&apos;s name ({'{guest_name}'}) and the minutes the code works for ({'{minutes}'}). The code itself sits
        in the email&apos;s Details block, which can&apos;t be taken out. The code is not a field, so it
        never goes in the subject or the inbox line. A line holding an empty guest name is left out.
        Each email shows on Emails sent. With Guest emails View, the Pepper
        page&apos;s Connect tab links to the design under Guests&apos; AI apps (Change the email with the code).
      </P>
      <H3>The name Pepper uses for your group</H3>
      <P>
        Pepper, the chat on your website and guests&apos; AI apps call your group by its{' '}
        <strong>Brand name</strong> (Brand &amp; theme, Name and logo). While that box is empty they use your
        account name, the one Macaroonie set your account up with. A new chat with Pepper starts with the name
        as it is then; a chat already open keeps the name it started with. Your own AI app gets the new name
        the next time it connects.
      </P>
      <P>
        Guests&apos; AI apps find your restaurants by the venue&apos;s name, your Brand name, the town or the
        postcode, and by a venue&apos;s own name while it has a look of its own (Website, Look and layout,
        Name on its pages): they then name it that way, for example &quot;One Thai
        Soho&quot;. Your account name, once you have a Brand name, is not a word they search by.
      </P>
      <H3>Settings, usage and activity</H3>
      <P>
        People who can manage Pepper (owners and admins, unless your roles say otherwise) see{' '}
        <strong>Settings</strong> and <strong>Activity</strong> on the Pepper page. The line under the
        page&apos;s name says how much of the month&apos;s allowance is used. Settings opens with this
        month&apos;s use, then <strong>What is switched on</strong>: Pepper for your staff, looking things up
        on the web, confirming checks by voice, guests&apos; AI apps and the website chat, with one Save
        changes. The web and voice switches need Pepper for your staff switched on: with that off they are
        greyed out. The chats share a monthly allowance; when it is used up they pause until the day it
        starts again, and the AI app connectors keep working. Activity lists the last 100 changes made
        through Pepper, the website chat and AI apps: what, by whom and from where; a booking that broke
        a booking rule is marked. Leaving a tab with a change not saved asks first.
      </P>
      <P>
        Usage counts what each reply costs, not just its length: what Pepper writes counts five
        times, and the earlier part of a chat it reads again counts a tenth or less. So a long
        chat costs much less than its size suggests, and an everyday question answered by the
        faster model uses only a small part of what the same question costs on the most
        capable one. A web search counts 2,500 units on top of what Pepper reads from it.{' '}
        <strong>Who uses it this month</strong>{' '}
        shows each person&apos;s answers from Pepper, their part of the month&apos;s allowance, and how much
        of today&apos;s share they have used.
      </P>
      <DataTable
        head={['Fair use and privacy', 'What it does']}
        rows={[
          ['Each person\'s daily share', 'How much of the month\'s allowance one person can use in a day (10%, 25% or 50%, or no daily limit; 25% to start). Someone who reaches it gets a message saying so and can use Pepper again the next day; everyone else carries on.'],
          ['Keep chats for', 'Chats nobody has used for this long (30, 90 or 180 days, or a year; 90 to start) are deleted with their attached files. Chats can hold guests\' names and phone numbers, so keep them no longer than you need.'],
        ]}
      />
      <P>
        The card has its own Save. The details in Activity are cleared after a year; the line
        saying what was done stays.
      </P>
      <H3>What each request to the AI model costs</H3>
      <P>
        Every time Pepper asks the AI model something (a step of a chat, reading an
        invoice or a menu, building a report, a local info search) it is kept for 90 days: when,
        what for, which model answered, how much it read and wrote, how long it took and what it
        cost. In <strong>Reports</strong>, the starter <strong>Pepper&apos;s cost by model</strong> shows
        each model&apos;s requests, the estimated cost in dollars and the cost and time of one request;
        tap a model to see what the requests were for. The subject is <strong>Pepper&apos;s model
        requests</strong> (needs View on Pepper). The cost is an estimate at each model&apos;s list
        prices; who asked isn&apos;t in it.
      </P>
      <H3>Guests&apos; details in Pepper&apos;s chats</H3>
      <P>
        When you anonymise a customer (Customers page, or by asking Pepper), their name, email
        and phone are also removed from Pepper&apos;s chats, the website chat and the Activity
        details, written as [removed]. A chat they were removed from is closed: you can still
        read it, but not carry on in it. It shows <em>A guest&apos;s details were erased from this
        chat</em> and a <strong>Start a new chat</strong> button, and the chat list marks it.
      </P>
      <InfoBox type="info">
        Their details are found as written on their customer record, bookings and orders. A
        first name on its own, or a phone number written another way, isn&apos;t found, so
        don&apos;t keep guests&apos; details in chats longer than you need them.
      </InfoBox>
      <P>
        Pepper has its own switch on the Roles and access page (Modules tab), and its own line in each
        role: None hides it, View lets someone chat with it. Switching it off stops Pepper and
        the staff connector; the website chat and guests&apos; AI apps have their own switches
        in Settings.
      </P>
      <H3>Turning the chats on (platform admins)</H3>
      <P>
        The chats need an Anthropic API key. On the <strong>Platform</strong> page, open the{' '}
        <strong>AI usage</strong> tab, paste the key into <strong>Anthropic API key</strong>{' '}
        and press <strong>Check and save</strong>. The key is checked with Anthropic before it
        is saved (stored encrypted), and afterwards only its last four characters are shown. The chats use it
        straight away (within a few seconds on every server). <strong>Check the key now</strong>{' '}
        tests the key in use; <strong>Remove the saved key</strong> (asks you to confirm) goes back
        to the key in the server's settings file, if there is one. If a key stops working, staff
        see "The AI assistant's key isn't working" in the chat until a new one is saved.
      </P>
      <P>
        Web search is switched on by each restaurant group (Pepper → Settings). It works unless
        web search has been switched off for the Anthropic account the key belongs to (an
        administrator can do that in the Claude Console): while it is off there, Pepper answers
        without it and says <em>Web search wasn&apos;t available for this one</em>. The AI usage
        tab says which groups have web search on and how many searches each has made this month;
        Anthropic charges for each search on top of the usual use.
      </P>
      <H3>Image makers for pictures (platform admins)</H3>
      <P>
        Each restaurant group pays for its own pictures, with its own key. On the{' '}
        <strong>Platform</strong> page, <strong>AI usage</strong> tab, open{' '}
        <strong>Image makers</strong> under the group. There is a row for ChatGPT (OpenAI),
        Gemini (Google) and Grok (xAI): press <strong>Add a key</strong>, paste the group&apos;s key and press{' '}
        <strong>Check and save</strong>. The key is checked with the maker first and stored
        encrypted; afterwards only its last four characters show. Leave the model empty to use
        the maker&apos;s usual one. Under each key the form says where to get one: ChatGPT
        needs an API key from platform.openai.com (not a ChatGPT sign-in), with the
        organisation verified for gpt-image-1.
      </P>
      <P>
        <strong>Switched on</strong> lets Pepper use that maker; <strong>Pepper&apos;s first
        choice</strong> is the one it uses unless someone names another. The group&apos;s first
        key becomes its first choice. <strong>Change</strong> opens a saved one: <strong>Check the key now</strong> tests it,
        and <strong>Remove the key</strong> (asks you to confirm) deletes it; pictures already made stay
        in the group&apos;s Media library. The row shows the makers set up and how many pictures
        the group made this month.
      </P>
      <H3>Reading the Backlog board (platform admins)</H3>
      <P>
        Platform admins can ask Pepper, or an AI app connected to the staff connector, about the
        platform&apos;s <strong>Backlog</strong> board: what is in a column, the open bugs, the items
        with a label, or one item&apos;s whole description by its title. It can also add, move and
        change items, each on a card you confirm (below). Done items are left
        out unless you ask for them, and a long list says how many more items matched, so ask for a
        column, a type, a priority, a label or some words to narrow it. When only Done items, or
        items in another column, match what you asked, Pepper says so rather than that there is
        nothing. When two items have exactly the same title (an issue reported twice and promoted
        twice), asking for that title gives you all of them, each with its column and its whole
        description.
      </P>
      <P>
        Nobody else gets these tools: they aren&apos;t in anyone else&apos;s chat or connected app,
        whatever their role. An access token or connected app gets them while the person who made
        it is a platform admin; if they stop being one, the tools go from their apps straight away.
        Everything else the app can do is still that person&apos;s own role in the restaurant
        group, as with anyone&apos;s token: a platform admin who is an operator there gets an
        operator&apos;s tools and these, not a platform admin&apos;s full access. The token must
        belong to a team member of the restaurant group it was made in, as any token does. A chat in which a platform admin asked about the Backlog board carries on for
        whoever uses it next (someone switched in on a shared tablet, or the admin after they stop
        being one), but Pepper can&apos;t read the board for them.
      </P>
      <H3>Adding, moving and changing Backlog items (platform admins)</H3>
      <P>
        A platform admin can ask Pepper to add an item to the Backlog board (its title, and if you
        like a description, type, priority, labels, story points and column, at the top or the
        bottom), to move an item to another column or place (the top, the bottom or a place number,
        1 being the top), or to change an item&apos;s title, description, type, priority, labels
        (added or taken off, the others stay) or story points. Pepper names an item by its title.
        Each change shows a card first: the new item with every field, where an item moves from and
        to, or each field before and after (a description in full). Nothing changes until you press
        the card&apos;s button, and then it changes the item the card showed, even if items were
        added, renamed or moved on the board while the card waited; if that item has gone, nothing
        changes.
        When an item with exactly the same title is already on the board, the card for a new one
        says where it is, and you decide. When two items share a title, Pepper asks which one by its
        column (and its place, when both are in one column).
      </P>
      <P>
        <strong>Undo</strong> on a done card works for 10 minutes: it takes a new item off the board,
        puts a moved item back where it was, or puts back the fields a change set. It refuses, and
        says why, when someone changed the item on the board since (or moved items in above it),
        so their change is never thrown away. Deleting an item is still done on the Backlog page.
      </P>
      <P>
        These changes are made in person only: not on a shared tablet, and never for someone
        switched in on one. A read-only access token can&apos;t make them; an ordinary access token
        of a platform admin can, straight away with no card, as with any change a connected app
        makes. Some places in a column can&apos;t be reached in one move. Behind the places you see,
        the board keeps a hidden order number for each item, and items added on the Backlog page all
        start with the same one, so the board shows them in the order they were added; a move
        can&apos;t go between two items that share that hidden number. Pepper then says the nearest
        places it can use, or move it by dragging on the Backlog page. The board is the
        platform&apos;s, not a restaurant group&apos;s, so these changes aren&apos;t on any
        group&apos;s Activity tab, Done by Pepper list or reports.
      </P>
      <H3>Role descriptions and pages suggested to a role</H3>
      <P>
        Each role in Settings, Roles and access can have a role description: what people in the role do day to
        day, like a job description. Pepper can read it, and the Owner can ask Pepper to write it:
        paste a job description or say what the role does, and Pepper drafts it and shows it on a card
        with the role and, when there is one already, the description it replaces. Confirm saves it;
        Undo, for 10 minutes, puts the old one back, unless someone changed it on the Roles and access page in the
        meantime. Pepper writes plain paragraphs and lists (numbered items stay one list, even with blank
        lines between them); bold, italic, underline and headings are for the editor on the Roles and access page, and
        neither makes links. Only the Owner can save a description, so Pepper says so to anyone else before
        any card. A role you have open on the Roles and access page after pressing Ask Pepper to help write it checks
        for Pepper&apos;s description every few seconds and shows it within a few seconds, already saved,
        unless you have typed in the box: then your words stay with a note that a newer description was
        saved, and its Save details keeps the saved one unless you changed the box (Help, Access, Role
        description: what the role does day to day).
      </P>
      <P>
        Pepper can also suggest pages from the description to everyone in a role, for example
        &quot;suggest the Cook role the pages they need&quot;. It picks up to six of the pages people in
        that role can open, each with a short note saying why, and shows them on a card. Once you
        confirm, the pages show on Home for everyone in the role, signed with your name, and each person
        pins them or dismisses them (Help, Home, Suggest a page to a role). A page already suggested to
        the role is left out, and so is one that isn&apos;t in your own menu, as when you suggest a page on
        the Side menu page: you can suggest only pages you can open yourself. Undo takes the suggestions
        off again. Suggesting needs Side menu at Manage (the Owner by default). Home shows only a few
        suggestions at a time (Help, Home, Suggested for you), so suggest the pages that matter most.
      </P>
    </section>
  )
}
