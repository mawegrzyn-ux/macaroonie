// src/pages/help/cash-recon.jsx
// The Help page's "Cash Reconciliation" section. Help.jsx gathers every file in this
// folder (except parts.jsx) and shows them by order, then id.
import { H2, H3, P, InfoBox, DataTable } from './parts.jsx'

export const id = 'cash-recon'
export const label = 'Cash-up'
export const order = 160

// ── CASH RECONCILIATION ────────────────────────────
export function Section() {
  return (
    <section id="cash-recon" data-help="">
      <H2>Cash-up</H2>
      <P>
        <strong>Cash-up</strong> (Money, Cash-up) is where you say what was sold and what is in the till, one
        day at a time, and see at once whether the two agree. The line under the page&apos;s name says how the
        week stands: which days are sent in, and which don&apos;t balance and by how much.
      </P>
      <H3>One day&apos;s cash-up</H3>
      <P>
        Tap a day. Fill in <strong>Income</strong> (what the tills and apps say you sold),{' '}
        <strong>Service charges and tips</strong>, <strong>Takings</strong> (what you counted: the cash, and
        the totals of the card machines) and <strong>Petty cash</strong>. Each adds itself up. The figures
        save as you type, and the top of the page says when they are saved. You can type or paste an amount
        with its pound sign and commas.
      </P>
      <P>
        <strong>Does it balance?</strong> beside them says it in words: what should be there, what is there,
        and <em>Balances</em>, <em>£12.40 short</em> or <em>£3.00 over</em>. When the day is right, tap{' '}
        <strong>Send in the day</strong>. One that doesn&apos;t balance asks first, as only an owner or admin can
        open it again.
      </P>
      <DataTable
        head={['A day says', 'It means']}
        rows={[
          ['Not started', 'Nothing is entered yet.'],
          ['Not sent in', 'It has figures, and they can still be changed.'],
          ['Sent in', 'It is done and locked. An owner or admin can open it again.'],
        ]}
      />
      <H3>Petty cash</H3>
      <P>
        Under the day&apos;s <strong>Petty cash</strong>, tap <strong>Add an expense</strong>: what it was for,
        a category if you use them, and the <strong>Amount, with VAT</strong> (what actually left the till).
        <strong>Of which VAT</strong> is for your records: it is never added to or taken off a total. Tap{' '}
        <strong>Add it</strong>: a day can&apos;t be sent in while an expense is typed and not added. Attach a photo of the receipt with your camera or from your library.
        The same form is available on your phone under <strong>/mobile → Expenses</strong>.
      </P>
      <P>
        With Pepper switched on, <strong>Photograph the receipt</strong> at the top of the form fills it in
        for you: Pepper reads the shop and what was bought, the total paid, the VAT (only when the receipt
        prints it), whether it was paid by card, and picks the venue's category that fits. The photo becomes
        the expense's receipt. Check the figures and save as usual. If the receipt has another date, the
        form says so; on the phone a new expense can go on that day instead.
      </P>
      <H3>What was on the receipt</H3>
      <P>
        An expense opens with one line that sums it up, and under it the items: what each was, how many when the
        receipt says so, and what it cost. Pepper fills them in when it reads the receipt. To type them, tap{' '}
        <strong>List the items</strong>; to put one right, take one off or add one, tap{' '}
        <strong>Change the items</strong>. An expense can do without them.
      </P>
      <P>
        If the items don&apos;t come to what was paid, a line says by how much. VAT added at the end, a service charge or a
        discount is usually why, and it never stops you saving. Money off goes in with a minus. An amount Pepper
        can&apos;t read is left as <em>no amount</em>, never guessed.
      </P>
      <P>
        Expenses saved before 26 December 2026 have no items. Open the receipt and tap{' '}
        <strong>Read the items off the receipt</strong>, check what Pepper read, then <strong>Save the items</strong>.
        Like a receipt photo, the items can be added or changed on a day that is sent in: they change none of its figures.
      </P>
      <H3>Looking at a receipt</H3>
      <P>
        Tap a receipt&apos;s picture, on the day, the receipts page, the phone or the cash dashboard, and it opens over the
        page. Pinch, double tap or use the buttons to zoom, drag to move, and <strong>Turn</strong> one that was
        photographed sideways. A long till receipt opens wide enough to read, from its top;{' '}
        <strong>All of it</strong> shows the whole of it. The arrows go to the receipts before and after. What it was
        for and its items are beside it, or under it on a phone. <strong>Open the file</strong> and{' '}
        <strong>Download</strong> give the original. Closing it leaves you where you were.
      </P>
      <P>
        A PDF shows on a computer whose browser can do that; on a phone or tablet, tap <strong>Open the PDF</strong>.
      </P>
      <H3>All the receipts of a week</H3>
      <P>
        Tap <strong>Receipts</strong> on Cash-up&apos;s week, or Money, <strong>Petty cash receipts</strong>: every
        expense of the week on one page, day by day, with its receipt, items, category, total, and whether it came from the till or
        was paid by card. Go back and forward a week, or tap <strong>Dates</strong> for any two dates, up to a year. The totals keep
        the till&apos;s cash and the card apart, and add up each category.
      </P>
      <P>
        <strong>No receipt</strong> marks an expense that has none, and the button at the top shows only those. A
        receipt split into several expenses is one receipt with its parts under it. On the phone it is under
        Expenses, <strong>See the receipts on one page</strong>.
      </P>
      <H3>One receipt, several expenses</H3>
      <P>
        A supermarket receipt can hold food and cleaning together. When Pepper finds things for different
        categories on a receipt, and what they cost makes up the total, the form offers{' '}
        <strong>Split it into 2</strong> (or more), beside <strong>Keep it as one</strong>. For any other
        receipt, type the amount and tap <strong>Split it into parts</strong>: no Pepper is needed.
      </P>
      <P>
        Each part has what it was for, its category, its amount, its VAT and its items; while you change the items, one can be moved to another part. The line under them says what is
        left to share out: <strong>Put the £4.00 left here</strong> gives it to a part that has no amount yet, and{' '}
        <strong>Add a part</strong> makes another. <strong>Save</strong> works once the parts add up to the
        receipt. VAT left over is said, and doesn&apos;t stop you. The parts are saved together as expenses of
        their own, each with the same photo of the receipt. Taking the receipt off one of them leaves it on
        the others.
      </P>
      <H3>Expenses from a card statement</H3>
      <P>
        With Pepper switched on, <strong>Read a card statement</strong> (beside Add an expense, and at the top
        of Expenses on the phone) takes a photo or a PDF of a bank or card statement and lists what was paid.
        Untick what isn&apos;t the restaurant&apos;s, pick a category where one is missing, and tap{' '}
        <strong>Save</strong>: each goes on its own day as <strong>Paid by card</strong>, so nothing comes off
        the till&apos;s cash. The statement itself isn&apos;t kept.
      </P>
      <P>
        A payment that looks like an expense you already have (the same amount, up to three days apart) isn&apos;t
        ticked and says which one it is; tick it if it is another. Payments in and refunds are left out and
        counted. A payment on a day that is sent in can&apos;t be saved until an owner or admin opens that day
        again. A long statement is read up to 100 payments at a time.
      </P>
      <P>
        If the connection drops while either is saving, press <strong>Save</strong> again: nothing is added twice.
      </P>
      <P>
        If an expense was paid with a card rather than cash from the till, tick{' '}
        <strong>Paid by card</strong> on the expense. It's still recorded, with its receipt
        and VAT, and shows a small <strong>Card</strong> tag in the list. But it's left out
        of Total Expenses and the variance, because that money never came out of
        the till. The day and the week list them apart, as not from the till, so you can
        still see what was spent.
      </P>
      <P>
        Once a day is sent in, its petty cash is locked like the rest of its figures: nothing can be added,
        changed or deleted (on the page, the phone or by Pepper) until an owner or admin opens the day again.
        A receipt photo can still be attached.
      </P>
      <P>
        A day that is sent in can&apos;t be typed in. An owner or admin taps <strong>Open it again</strong> to
        change it, then sends it in again. If a figure can&apos;t be saved, the page says so and why, and the
        boxes turn red until a save goes through: what they show is not saved yet.
      </P>
      <H3>The week: Grid or Days</H3>
      <P>
        <strong>Grid</strong> shows every day beside the others: income, takings and what was paid out of the
        till, ending in one <strong>Variance</strong> line that says which day is short or over. You can type in
        it. <strong>Days</strong> shows a row for each day with its total and whether it balances. Tap a
        day&apos;s name in either to open it. The arrows move a week; the dates between them open a calendar.
      </P>
      <H3>How the variance works</H3>
      <P>
        Before the cash is counted, staff pay the day's expenses and the cash wages out of the
        till, so the cash they count is exactly what goes to the bank. The variance adds
        those payouts back: <strong>Takings + cash expenses + cash wages paid that day −
        (Income + Other money in)</strong>, adjusted for service charges. Zero means balanced, a
        minus figure is <strong>short</strong> (red) and a plus figure is <strong>over</strong> (amber).
      </P>
      <P>
        Each day's variance includes that day's cash expenses and the cash wages whose{' '}
        <strong>Paid on</strong> day is that day (set it on the Wages page, see below). A cash
        wage with no Paid on day is only added to the <strong>week's</strong> variance, so the
        day its cash came out would show short. The week grid shows wages per day in the
        "Paid out of till" section, with any amount that has no day flagged under the week
        total. Expenses paid by card never came out of the till, so they are not added back.
      </P>
      <H3>Money in that isn't sales (gift vouchers sold)</H3>
      <P>
        Some money comes into the till without being a sale: a gift voucher sold for cash, a
        deposit taken for a party. The cash is in the till, so the day has to expect it or it
        shows over. But it isn't income yet: the meal the voucher pays for is the sale, when it
        is eaten. Counted as income, the same money would be in Total Income twice.
      </P>
      <P>
        For such money, add an income source (for example <strong>Vouchers sold</strong>) and
        turn off <strong>Counts as sales</strong> on it (the cog, <strong>Income</strong>, then the pencil on the source). Its amounts still count in the cash-up, so the day
        balances, but they show on their own line, <strong>Other money in</strong>, under Total
        Income on the day, in the week grid and on the Cash Dashboard's Day balance, Week balance
        and Week summary. Total Income, and the cash reports' Income, are sales only. The source
        has a <strong>Not sales</strong> tag in the settings list and on the day, and{' '}
        <em>(not sales)</em> beside its name in the grids. Ask Pepper about a day or a week and its
        answer gives Other money in beside Income too, so the figures add up to the variance.
      </P>
      <DataTable
        head={['How an income source is set', 'In the cash-up (expected in the till)', 'In Total Income']}
        rows={[
          ['Counts as sales (the usual)', 'Yes', 'Yes'],
          ['Counts as sales off (vouchers sold, deposits)', 'Yes, as Other money in', 'No'],
          ['Exclude from reconciliation totals (paid to the bank by someone else)', 'No', 'No'],
        ]}
      />
      <P>
        Example: £100 of food and a £50 voucher, both paid in cash. Cash takings £150, Total
        Income £100, Other money in £50: balanced. When the voucher is spent, the meal is income
        on that day, and what the voucher paid goes on a payment channel that doesn't count as
        cash. Vouchers sold online or from the office never reach a day's cash-up.
      </P>
      <P>
        From the till, a closed day fills these for you once Store tech → Till to cash-up maps{' '}
        <strong>Money vouchers sold</strong> to the not-sales source, <strong>Item vouchers sold</strong> to a source
        that counts as sales, and <strong>Gift vouchers taken</strong> to a payment channel with Counts as cash off
        (Help, Till, Gift vouchers in the X, the Z and Cash-up). A voucher sale refunded on a later day comes off
        what it was sold under that day, not off the food. Don&apos;t map Money vouchers sold to a source that
        counts as sales: the voucher and then the meal it pays for would both be income. A dish (item) voucher is
        the other way round: the dish it covers is sold at nothing when it is eaten, and its VAT is on the day it is
        sold, so its money is income on the day it is sold, or it is never income at all.
      </P>
      <H3>Wages</H3>
      <P>
        Open a week's <strong>Wages</strong> card to log staff pay. The Wages page, the Cash
        Dashboard's Wages paid and Week staff list widgets, and the phone Wages page all show the
        same list: <strong>Name</strong>, <strong>Total</strong> (what they're owed for the week),{' '}
        <strong>Bank</strong> (the part paid by bank transfer), <strong>Paid</strong> (the cash handed
        over from the till), <strong>Paid on</strong> and <strong>Notes</strong>. Bank fills in from the
        person's Paid by setting on the Staff page when a total is entered, and can be changed. Tap{' '}
        <strong>Full</strong> to pay someone the cash part (total less bank), or{' '}
        <strong>Pay everyone in full</strong>. Nothing is written until you tap{' '}
        <strong>Save</strong>; <strong>Throw away all changes</strong> puts back what was last saved.
        On a tablet held upright each person&apos;s Notes are on a second line under their name.
      </P>
      <P>
        Only the days are sent in, not the wages, so the list is never locked. The
        totals under the list show Total, Bank transfer, Paid (cash) and Cash left to pay. Only
        cash counts in the day's balance; bank transfers never come out of the till.
      </P>
      <P>
        <strong>Paid on</strong> is the day the cash came out of the till. It fills in today (or
        the day selected on the dashboard) when you enter a payment; change it per person, or
        use <strong>Everyone paid on</strong>.
      </P>
      <P>
        <strong>Not paid in full.</strong> If someone is paid part of their cash in hand, the row
        shows what's left, and the Rota adds it to their pay next week as{' '}
        <strong>Owed from last week</strong>. A row with nothing paid in cash isn't carried (it
        may have gone by bank transfer, or not be paid yet).
      </P>
      <DataTable
        head={['Control', 'What it does']}
        rows={[
          ['Start new weeks with this list', 'Saves the current week\'s staff list (who\'s included) as this venue\'s default. Any future week you open that has no saved wages yet auto-populates from this list instead of your full staff roster.'],
          ['Copy another week', 'Replaces the list with the names and totals from one of the last 8 weeks (nothing marked paid). Save to keep it.'],
          ['Cash-only net balance', 'The net cash position (in the daily/weekly totals) subtracts only the cash-paid portion of wages, not the full wage cost — a wage paid by bank transfer no longer drags down your cash figure.'],
          ['Imbalance flag', 'An amber warning icon appears wherever a week\'s wages are shown whenever Total wages doesn\'t match Cash paid, so a data-entry slip doesn\'t go unnoticed.'],
        ]}
      />
      <InfoBox type="tip">
        "Start new weeks with this list" keeps who is on the list, not what they are paid. Ad-hoc entries (a name typed in without picking
        an existing staff member) aren't included in the default — only staff you've added
        in Settings have a stable identity to carry over week to week.
      </InfoBox>
      <H3>Settings</H3>
      <P>
        The gear icon manages your income sources, payment channels, service charge
        sources and expense categories, all drag-reorderable, and the venue's Loyverse link
        (see Fill from Loyverse below). The staff list has moved to its
        own <strong>Staff</strong> page in the menu (see Staff &amp; Rota).
      </P>
      <H3>Fields filled by other systems</H3>
      <P>
        On the <strong>Income</strong>, <strong>Takings</strong> and{' '}
        <strong>Service charges</strong> tabs, a field another system fills says so under its
        name, for example <em>Filled by Tills and kiosks: All sales − Refunds</em> or{' '}
        <em>Filled by GloriaFood: Payment: Paid online</em>. A field can be filled by more
        than one. Fields with no such line are typed in on the day.
      </P>
      <P>
        The <strong>Filled from other systems</strong> box at the top of each tab lists those
        systems; tap one to change what it fills: tills and kiosks open{' '}
        <strong>Store tech → Till to cash-up</strong>, Loyverse, GloriaFood and Deliveroo and Just Eat open their own
        tabs here. Online orders don't fill the cash-up yet, so they don't show.
      </P>
      <H3>Staff list — Fixed or Hourly</H3>
      <P>
        Each person on the Staff page has a <strong>pay type</strong>. Hourly staff are paid hours
        times rate, so their default rate is per hour. Fixed staff are paid a set amount per week,
        per day worked, or per shift. The list shows each person's type and rate (for example
        "Hourly, £12.50/hr" or "Fixed, £80.00/day").
      </P>
      <P>
        The pay type is used whenever that person is added to a week: a new week filled from
        your staff list, or someone added on the Wages page or the Week staff list widget, starts
        with their weekly amount if they're Fixed per week, and blank otherwise (hourly, per-day
        and per-shift pay depends on the rota). The quickest way to fill a week from the rota is
        the <strong>Put this pay in the wages</strong> button on the Rota page. Typing a Total on the
        Wages list sets that week's amount directly.
      </P>
      <H3>Service charge sources — Takings/Income effect</H3>
      <P>
        Each service charge or tips source has two independent settings — <strong>Effect on
        Takings</strong> and <strong>Effect on Income</strong> — each set to <strong>No
        effect</strong>, <strong>Add</strong>, or <strong>Take off</strong>. Together they
        control how that source adjusts the day's reconciliation variance (the figure
        comparing what you'd expect in the till against what was actually counted):
      </P>
      <DataTable
        head={['Scenario', 'Set it to']}
        rows={[
          ['The SC amount lands in the till (counted in Takings) but isn\'t part of your declared Income total.', 'Takings: Add. Income: No effect.'],
          ['The SC amount is already counted in Income, but never physically reaches the till (paid out separately, or card-only).', 'Takings: No effect. Income: Take off.'],
          ['The SC is counted in both Income and the till — no imbalance to correct for.', 'Takings: No effect. Income: No effect (or Add + Take off, which also nets to zero).'],
          ['A source that needs the opposite of the usual direction — e.g. an amount refunded out of the till separately, so it should reduce the expected till figure instead of adding to it.', 'Takings: Take off.'],
        ]}
      />
      <InfoBox type="tip">
        If you're not sure, leave both at <strong>No effect</strong> — the source still shows
        up in the Service Charges &amp; Tips section and its own total, it just won't be
        factored into the Variance line. You can always come back and set the effects once
        you've worked out how that particular charge flows through your till.
      </InfoBox>
      <H3>Send in the week asks first</H3>
      <P>
        <strong>Send in the week</strong> sends nothing until you answer. It says how many days it will send in
        and for which venue, how many have figures, and names the days with nothing entered that go in with no
        takings. If no day has anything entered, it says that first. Tap{' '}
        <strong>Yes, send in the week</strong> or <strong>Cancel</strong>. Days after today are never sent. Days
        with nothing entered are sent only with <strong>Send in empty days with the week</strong> on (Cash-up settings, How it works), and never on a day the venue is closed. A day someone opened and saved with nothing
        but zeros is sent either way.
      </P>
      <H3>Sending in once a week</H3>
      <P>
        In Cash-up settings, How it works, <strong>When days are sent in</strong> (owners and admins), a venue can
        choose <strong>Once a week</strong> in place of <strong>Each day</strong>. Days are then filled in and
        saved as you go, and the whole week goes in one go with <strong>Send in the week</strong>, on the week
        or on the phone&apos;s Cash-up list; a day can&apos;t be sent in on its own. Home counts a day with
        figures as done and, from the Monday, asks for last week to be sent in (late from the Tuesday). Owners
        and admins can tap <strong>Open the week again</strong>, which asks first too. Pepper can send a week in
        (&ldquo;send in last week&rsquo;s cash-up&rdquo;).
      </P>
      <H3>Fill in from your other tills</H3>
      <P>
        When a venue is linked to Loyverse, GloriaFood or the delivery apps (Deliveroo and Just Eat), a day and a week show one{' '}
        <strong>Fill in</strong> button for all of them. It opens each system&apos;s fill window in turn
        (see below). In Cash-up settings, How it works, <strong>Filling in from other tills</strong> has{' '}
        <strong>Fill in straight away</strong>: the button then fills at once and says what
        it did, leaving out the days already sent in and, over a week, days with no sales and days still to come.
      </P>
      <P>
        The <strong>Scheduled fill</strong> (same card) fills the day just ended and the two days before it
        every morning at the time you set (venue time), from every linked system. It never touches a day already sent in, and it leaves alone any figure someone changed by hand since the last fill: the
        card below the switch says when it last ran and what it filled, skipped or kept.
      </P>
      <H3>Fill from Loyverse</H3>
      <P>
        If the venue sells through a <strong>Loyverse</strong> till, Cash-up can fill a day's
        income, service charges and takings from Loyverse instead of you typing them in. The Loyverse
        account and the venue's store are set up on the <strong>Sales imports</strong> page (see
        Sales imports); the mapping is set once per venue in Cash-up settings (gear icon) &gt;{' '}
        <strong>Loyverse</strong> (owners and admins):
      </P>
      <DataTable
        head={['Step', 'What to do']}
        rows={[
          ['1. Connect the account', 'On the Sales imports page (Money > Sales imports) tap Connect a till and paste a Loyverse access token (Loyverse Back Office > Integrations > Access tokens). It is checked with Loyverse before it is saved, stored encrypted and never shown again.'],
          ['2. Link the store', 'On the same page tap Link a venue: choose the venue, its Loyverse store and when its trading day starts (sales before that time count on the day before; e.g. 04:00 if you trade past midnight).'],
          ['3. Open the Loyverse tab', 'Back in Cash-up settings > Loyverse, the venue shows its store and day start, with a link to change them on Sales imports.'],
          ['4. Map the lines', 'Each income source, service charge source and payment channel gets a list of Loyverse figures. Tap Add, choose Add (+) or Subtract (-), then a figure. The line is filled with the sum. Tap + or - on a figure to flip it, or x to remove it. Lines with nothing mapped are never changed.'],
          ['5. Save', 'Nothing is kept until you tap Save. Match payment types by name maps each payment channel to the Loyverse payment type with the same name in one go.'],
        ]}
      />
      <DataTable
        head={['Figure', 'What it is']}
        rows={[
          ['Gross sales', 'Every item sold, before discounts and refunds (as in the Loyverse sales summary).'],
          ['Net sales', 'Gross sales less refunds and discounts.'],
          ['Refunds / Discounts / Taxes', 'What was refunded, discounted or charged in tax that day (refunded discounts and tax are taken off).'],
          ['Tips / Surcharges', 'Tips and surcharges added at payment, less any refunded.'],
          ['Total collected', 'Money taken by every payment type, less money refunded.'],
          ['Item', 'One item, e.g. a Gratuity item rung up on the bill: its sales after discounts, less refunds of it.'],
          ['Category', 'Every item in a Loyverse category, after discounts, less refunds.'],
          ['Payment type', 'Money taken by one payment type (Cash, Card, Deliveroo...), less money refunded to it.'],
        ]}
      />
      <P>
        A typical setup: income <em>Loyverse sales</em> = Gross sales minus the Gratuity item;
        service charge <em>Gratuity</em> = the Gratuity item plus Tips; each takings channel = its
        payment type.
      </P>
      <P>
        Then tap <strong>Fill in</strong> at the top of a day or a week, or use the <strong>Import from Loyverse / GloriaFood</strong>{' '}
        widget on a dashboard (see Cash Dashboard). A window shows each mapped line with the Loyverse figure and
        what Cash-up has now ("same now", "empty now" or the current amount), plus the
        day's receipts, gross sales and any payment types Loyverse took money on that are not
        mapped to a channel. Tick the days to fill and tap <strong>Fill</strong>. Only mapped lines
        are written, their notes stay, and <strong>a day already sent in is never changed</strong>
        (open it again first). You can fill the same day again after late sales; it just rewrites the
        mapped lines. A day where refunds were bigger than sales can show a minus figure.
      </P>
      <P>
        The figures come from the Loyverse receipts Macaroonie has already stored (the Sales imports
        page keeps them in step with Loyverse), not from Loyverse at the moment you fill, so the
        window opens quickly and shows the same figures as reports. The top of the window says how
        far the sync has reached. A day nothing has come in for yet shows <strong>Not synced
        yet</strong> instead of zeros and can&apos;t be ticked: tap <strong>Sync now</strong>, wait a
        minute, then <strong>Read again</strong>. A receipt that reaches Loyverse late (a till that
        was offline) is picked up by the next sync; fill the day again to take it in.
      </P>
      <InfoBox type="tip">
        If Loyverse stops accepting the token (it was deleted or the account changed), syncing
        stops and the Sales imports page shows the error. Make a new token in Loyverse and use{' '}
        <strong>Replace token</strong>.
      </InfoBox>
      <H3>Fill from GloriaFood</H3>
      <P>
        If guests order through <strong>GloriaFood</strong>, Cash-up can fill a day&apos;s income,
        service charges and takings from the venue&apos;s accepted GloriaFood orders, including how
        they were paid. GloriaFood only hands orders over as it accepts them (it has no history to
        read back), so orders count from the day you link the venue onwards; for earlier days, import
        GloriaFood&apos;s order export (see Import past GloriaFood orders below). Set it up once per
        venue in Cash-up settings (gear icon) &gt; <strong>GloriaFood</strong> (owners and admins):
      </P>
      <DataTable
        head={['Step', 'What to do']}
        rows={[
          ['1. Choose how orders arrive', '"GloriaFood sends them" (recommended): tap Link this venue, copy the address shown, then in the GloriaFood admin panel for that restaurant open Others > 3rd party integrations, add Push Accepted Order, paste the address as the endpoint and choose JSON. Or "Collect them every minute": add Poll Accepted Order v2 in GloriaFood, copy its key, paste it here and save. The key is checked with GloriaFood, stored encrypted and never shown again.'],
          ['2. Check it works', 'Place or accept a test order in GloriaFood. It shows under Latest orders received within a minute (test orders from GloriaFood\'s menu preview are marked and never counted). The first order also sets which GloriaFood restaurant this venue takes orders from; orders from any other restaurant are refused and the reason shows in red.'],
          ['3. Pick the day rule', 'An order counts on the day it is collected or delivered (or, if you prefer, the day it was accepted). Orders before the trading day start count on the day before.'],
          ['4. Map the lines', 'Same as Loyverse: each income source, service charge source and payment channel gets a list of GloriaFood figures, added or subtracted. Lines with nothing mapped are never changed.'],
          ['5. Save', 'Nothing is kept until you tap Save.'],
        ]}
      />
      <DataTable
        head={['Figure', 'What it is']}
        rows={[
          ['Order totals', 'What customers paid: food after discounts, tax, tips, delivery and service fees.'],
          ['Totals excluding tax', 'Order totals less the tax on them.'],
          ['Food subtotal / Items before discounts / Discounts', 'The dishes after discounts, at full price, and the promotions and coupons taken off.'],
          ['Delivery fees / Tips / Service fees / Tax', 'Each part of the orders on its own.'],
          ['Payment', 'Order totals paid one way: Paid online, Cash, Card at the counter, Card by phone. An order paid two ways counts under its main payment (the fill window says how many).'],
          ['Order type', 'Order totals of pickup, delivery, dine in, order ahead or table reservation orders.'],
        ]}
      />
      <P>
        A typical setup: income <em>GloriaFood sales</em> = Order totals minus Tips; service charge
        <em> Tips</em> = Tips; a <em>GloriaFood online</em> takings channel = Payment: Paid online.
        Then tap <strong>Fill in</strong> on a day or a week. The window works like the
        Loyverse one, and also lists payments that aren&apos;t mapped, cancelled orders and test orders
        (left out). Only accepted orders count; an order cancelled in GloriaFood later drops out the
        next time you fill.
      </P>
      <InfoBox type="tip">
        Guest names, phone numbers and addresses from GloriaFood are only kept for 30 days (the board
        needs them); the order amounts stay for your records.
      </InfoBox>
      <H3>See a day&apos;s GloriaFood orders</H3>
      <P>
        On a day, tap <strong>GloriaFood orders</strong> (next to Fill from GloriaFood; it also shows
        after the day is sent in, and to people who can only view Cash-up). The window lists every
        GloriaFood order on that trading day, the same way a fill counts them (your day rule and trading
        day start), with the orders counted, order totals, tips and the total by payment method at the
        top. Tap an order for its times, subtotal, delivery fee, service fees, tip, tax and how it was
        paid; orders GloriaFood sent directly also list their dishes. Cancelled, rejected and test orders
        are listed but crossed out, because they don&apos;t count. Imported orders carry an
        <strong> Imported</strong> label and say which file and line they came from. Use the arrows to
        step to the day before or after. Customer names and phone numbers aren&apos;t shown here.
      </P>
      <H3>Import past GloriaFood orders</H3>
      <P>
        For days before the venue was linked, export the order list (CSV, or the same saved as Excel)
        from the GloriaFood admin panel for that restaurant and import it in Cash-up settings &gt;
        <strong> GloriaFood</strong> &gt; <strong>Import past orders</strong> (owners and admins; link the
        venue first). Choose the file and the window shows what it found before anything is saved: how
        many orders to add, the dates, the accepted total by payment, rows it can&apos;t use (with the
        row number), and any figure your mapping uses that the file doesn&apos;t have. Tap
        <strong> Import</strong> to save them; Fill from GloriaFood then works for those days like any
        other. <strong>Template</strong> downloads an empty file with every column the import reads.
      </P>
      <DataTable
        head={['Column', 'Needed?', 'Used for']}
        rows={[
          ['Order ID', 'Must have', 'Matching: importing the same file again updates those orders instead of adding them twice.'],
          ['Outcome', 'Must have', 'Only accepted orders count; canceled, rejected and timed out ones are kept but left out.'],
          ['Total', 'Must have', 'Order totals and the payment and order type figures.'],
          ['Fulfillment date + Fulfillment time', 'Must have (or Confirmed date + Confirmed time)', 'Which day the order counts on. Confirmed date and time are used for the accepted-time day rule, and when an order has no fulfilment time.'],
          ['Payment method', 'Worth including', 'Payment figures (CASH, ONLINE, CARD...). Without it, fields mapped to a payment show £0 for imported days.'],
          ['Type', 'Worth including', 'Order type figures (pickup, delivery...).'],
          ['Channel, Subtotal, Total taxes, Tip amount - gross, Delivery fee, Service fees on subtotal, Service fees on total, Cash discounts, Currency, Card type', 'Optional', 'The matching figures. Left out, they count as £0.'],
        ]}
      />
      <InfoBox type="tip">
        The export has no dishes or discounts, so Items before discounts and Discounts are £0 for
        imported days: if your mapping uses them, map that line to Order totals or Food subtotal before
        filling past days (the import window warns you). Guest names, emails, phone numbers, addresses
        and comments in the file are never read or stored. Column order doesn&apos;t matter, and
        columns are found by their heading.
      </InfoBox>
      <InfoBox type="warn">
        Orders GloriaFood sent directly are never changed by an import, and rows from the time they
        started arriving onwards are left out, so nothing counts twice. If you open and save the file in
        Excel, check the order numbers: Excel can shorten them (for example 1.25E+09), and the import
        refuses those rows.
        A payment method the export spells its own way (for example a card option you named in
        GloriaFood) shows under that name when mapping. <strong>Remove imported orders</strong> takes
        them all out again; days already filled keep their figures until you fill them again.
      </InfoBox>
      <P>
        To look through imported orders one by one, open a day and tap <strong>GloriaFood orders</strong>.
        With <strong>Show GloriaFood orders on the Online orders board</strong> switched on, they also
        show on the board&apos;s past days (never on today&apos;s).
      </P>
      <H3>Fill from Deliveroo and Just Eat</H3>
      <P>
        Another tool can read your Deliveroo and Just Eat partner pages once a day and send the day&apos;s
        orders here, usually the morning after. Cash-up then fills in from them. They are records of past
        days: they never reach the kitchen, the live orders or a sound. Owners and admins set it up once
        for each venue, in Cash-up settings (gear icon) &gt; <strong>Deliveroo and Just Eat</strong>:
      </P>
      <DataTable
        head={['Step', 'What to do']}
        rows={[
          ['1. Make a key', 'Tap Make a key and copy it straight into the other tool. It is shown only once. If it is lost or gets out, tap Replace the key: the old one stops at once. Never send the key in a chat or an email.'],
          ['2. Copy the address', 'Put the address shown there into the other tool as the place to send the daily report. It is the same address for every venue; the key says which venue the orders are for, never the restaurant name in the report.'],
          ['3. How the key is sent', 'With each report, as the heading Authorization, with the word Bearer, a space and the key. A tool that asks for a token or a secret usually adds the word Bearer itself: paste only the key.'],
          ['4. Choose what fills each line', 'Tap Add on a line, then a figure. Take off subtracts it, for example Deliveroo orders with Deliveroo refunds taken off. Tap Save.'],
          ['5. Send one report', 'Ask the tool to send a day, then look at Did each day come in? on the same page.'],
        ]}
      />
      <DataTable
        head={['Figure', 'What it is']}
        rows={[
          ['Deliveroo: Orders', 'The subtotals of the day\'s orders. Deliveroo shows no other amount for an order.'],
          ['Deliveroo: Gross sales, Net sales', 'Deliveroo\'s own figures for the day.'],
          ['Just Eat: Orders', 'What guests paid: food, delivery and service fees, after discounts.'],
          ['Just Eat: Food subtotal, Delivery fees, Service fees, Discounts, StampCards', 'Each part on its own. StampCards don\'t seem to be taken off Just Eat\'s order totals: find out who pays for them before you use that figure.'],
          ['Just Eat: Total revenue', 'Just Eat\'s own figure for the day.'],
          ['Deliveroo: Refunds', 'What you paid back that day, on orders from any day. A refund on an order that is itself left out isn\'t taken off twice.'],
        ]}
      />
      <P>
        An order counts on the day it was placed, with your own start of the day: one placed at 01:00 counts on
        the day before when the day starts at 04:00. It comes with the next day&apos;s report, so if you trade past
        midnight, send a day in once the report after it has come. Cancelled, rejected and refunded orders are listed and not
        counted. An order with a status Macaroonie doesn&apos;t know is not counted either, and says it needs a look.
        VAT isn&apos;t sent, and the commission comes only on the weekly invoices, so neither can be filled in.
      </P>
      <P>
        <strong>Did each day come in?</strong> shows the last two weeks: a day that didn&apos;t come in, an app
        that is signed out (log in to it again in the other tool), and orders that couldn&apos;t be read. Such a day
        is <strong>not known</strong>. Its lines are left as they are and never filled with £0. Send the day
        again and it is put right: orders are updated, never doubled. An order that was sent before and
        isn&apos;t in the new report is kept, still counts, and is marked so you can check it.
      </P>
      <P>
        Tap <strong>Fill in</strong> on a day or a week as for the others. The fill that runs by itself goes back three
        days, so yesterday&apos;s orders are in at the latest the next morning. Set its time after the report usually
        arrives, for example 09:45, to have them the same morning. A day that is <strong>already sent in</strong> never changes: when its orders
        arrive or change afterwards, the day says so with both figures, and an owner or admin can open it again and fill it in.
      </P>
      <P>
        On a day, tap <strong>Deliveroo and Just Eat</strong> to see every order, its dishes and amounts, and the
        refunds dated that day. Each report is kept as it came for a year; the names of people who wrote a review are taken out of
        it after 30 days. The orders stay.
      </P>
      <P>
        <strong>Are these orders rung up on a till too?</strong> on the same page decides everything outside the cash-up. Say{' '}
        <strong>No, only on the apps</strong> and they count as Delivery apps in the sales figures and the forecast, and their dishes come
        off stock once <strong>Match the dish names</strong> says what each is on your menus. Say <strong>Yes</strong> and the till&apos;s
        sale counts instead. Until someone answers they count in neither, so nothing counts twice. Every order is in Online
        orders on its past day, and in Transactions, whatever the answer.
      </P>
      <P>
        The other tool must send <strong>one report for each day</strong>. When a week comes as one report, its orders are
        kept on their own days, but its totals are not used and the other days still wait for a report of their own.
      </P>
      <P>
        <strong>Payouts</strong> shows on the week once an app&apos;s weekly invoice has come with a report. It lists what each app
        says it paid you for each week. Look for the money in your bank, tap <strong>It arrived</strong>, put in the amount and the
        day, and Save. A smaller amount is marked as short, and a payout nobody has noted three days after its date
        says <strong>Check the bank</strong>. <strong>The invoice</strong> under each one has the sales, commission, advertising and VAT
        the app shows, and the orders held here for the same days once every one of those days has come in. Those two can differ: the apps
        count some things their own way. Macaroonie doesn&apos;t read your bank, so nothing is ticked off by itself.
      </P>
      <P>
        The reviews in a report go to <strong>Reviews</strong>, under To check. None goes on the website until someone puts it there.
      </P>
      <InfoBox type="warn">
        If you also ring these orders up on a till that fills the cash-up, map them only once, or the day counts them twice.
      </InfoBox>
    </section>
  )
}
