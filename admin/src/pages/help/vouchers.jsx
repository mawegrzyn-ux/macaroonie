// src/pages/help/vouchers.jsx
// The Help page's "Gift vouchers" section. Help.jsx gathers every file in
// this folder (except parts.jsx) and shows them by order, then id.
import { H2, H3, P, InfoBox, DataTable } from './parts.jsx'

export const id = 'vouchers'
export const label = 'Gift vouchers'
export const order = 355

export function Section() {
  return (
    <section id="vouchers" data-help="">
      <H2>Gift vouchers</H2>
      <P>
        Gift vouchers let guests give a meal with you. A <strong>money</strong> voucher holds a value (for example
        £50) that is spent over one or more visits, with what is left kept for next time. An <strong>item</strong>{' '}
        voucher buys a set dish or experience (for example Afternoon tea for two) and is used once. Open{' '}
        <strong>Gift vouchers</strong> in the menu, under Service. The line under the title says how many vouchers
        are still to be spent and what they are worth. It has five tabs: Vouchers (find one, and see every voucher), Sales (what was bought on your website and sold from the office), Designs (what
        you sell), Printed cards (cards to print, made in batches) and Settings.
      </P>
      <InfoBox type="info">
        You can set vouchers up, sell them from the office, print them and make printed cards, email them to their
        recipients and look after each one; each voucher has its own page for the guest. Guests buy them on your
        website, on its Gift vouchers page or wherever you put the Gift voucher shop block, paid by card to your own
        Stripe account, and check what is left on one, on its own or signed in to their guest account (see Checking
        what is left on a gift voucher, below). Staff sell vouchers at the till and take them as payment there.
        Guests spend them at your online checkout (Online Orders, Gift vouchers at checkout) and can pay with a money
        voucher on a kiosk (see Gift vouchers at the till and the kiosk, below).
        Gift vouchers start switched off, and nothing reaches guests until you switch them on in Settings and save.
      </InfoBox>

      <H3>The Vouchers tab</H3>
      <P>
        The box at the top finds a voucher: type its number, the last 4 characters of its code, a buyer&apos;s or
        recipient&apos;s name, or a whole email address, and tap <strong>Find</strong>. Under it are four figures: what
        is <strong>still to be spent</strong> on every voucher, which your group owes (on item vouchers the VAT was
        already paid when they were sold), what was <strong>sold this month</strong> and{' '}
        <strong>spent this month</strong>, and what <strong>runs out in the next 30 days</strong> (tap{' '}
        <strong>See them</strong> for those vouchers). Below is the list, newest first (vouchers sold together in
        their number order). Each voucher shows what is left (for example £30 left of £50) and its status, who it is
        for and who bought it, its design and where it was sold, its number (V and 8 digits) and the last 4
        characters of its code, and the last day it can be spent: it can be
        spent all through that day. A voucher that has had more added than it sold for reads, for example, £30 left
        (sold for £25), here and when you open it.
      </P>
      <P>
        If you type or scan a code, the page searches by its last 4 characters only, so the
        code never ends up anywhere it could be read later. That is also true of a code with a character wrong,
        missing or extra: the page says so, and if the voucher isn&apos;t found, check the code and type its last 4
        characters. <strong>Filter</strong> shows one status, design, kind or place it was sold. Tap a voucher to open it. Printed cards that
        were never sold (not sold yet, or cancelled with their batch) are on the Printed cards tab: the list shows them
        when you search for one, or filter by Not sold yet (a card waiting to be sold) or Never sold (one cancelled with
        its batch).
      </P>
      <P>
        A voucher that was <strong>never sold</strong> is left off the list too. Every time a guest presses Continue
        on your website a voucher is made, waiting for its payment; when they change something, their card is
        declined and they give up, or they don&apos;t pay within 30 minutes, that voucher is cancelled with nothing
        ever on it. The same goes for a waiting voucher you cancel yourself. These read <strong>Never sold</strong>,
        never as money taken off. Pick <strong>Never sold</strong> in the status filter to see them, or search for
        one by its number; <strong>Cancelled</strong> lists only vouchers that were sold and then cancelled.
      </P>

      <H3>One voucher</H3>
      <P>
        A voucher opens with what is left, its status and until when it can be spent, then what you can do with it, who
        it is for and who bought it, where it can be spent and how it was sold (and for an office sale how it was
        paid). Emails show only their first letter and their domain. Its emails and its history follow: every sale,
        spend, change and note, with what was left after each. The code itself is never shown here.
      </P>
      <P>
        The buttons are the ones this voucher and your role allow. Sending it again, printing, extending and changing
        the recipient come first; <strong>Put something right</strong> opens the rest: a new code, adjusting, a hold,
        cancelling and forgetting a person.
      </P>
      <DataTable
        head={['Action', 'Who', 'What it does']}
        rows={[
          ['Print', 'Gift vouchers Manage', 'Prints the voucher on A4 or A6 to hand over or post: each side on its own page with marks to cut along. Print opens your browser\'s print window (which can also save it as a PDF); Download a PDF makes the file on the server. The printout shows the code, so give it only to the person the voucher is for. Each print is kept in the voucher\'s history. A printed card not sold yet isn\'t printed here: its batch\'s files print it.'],
          ['Extend', 'Gift vouchers Manage', 'Pick the last day it can be spent and give a reason. Extending an expired voucher puts back what was left on it when it expired (and any refund that landed on it after that), less any spend recorded on it since. A used voucher can be extended once its date has passed, so that a correction can be added to it.'],
          ['Change recipient', 'Gift vouchers Manage', 'A new name and, if you type one, a new email. Leave the email empty to keep the one on file, or tick Take their email off. Save the recipient asks you to confirm.'],
          ['Send again', 'Gift vouchers Use', 'Emails the voucher, with its code, to the address on file again now (the recipient\'s, or the buyer\'s when there is no recipient email): never to an address typed here, so change the recipient first to send it elsewhere. 5 times in 24 hours at most. A gift waiting for its send date goes on that date. A gift that has gone to its recipient never goes to the buyer, even once the recipient\'s details are cleared: change the recipient to send it again.'],
          ['New code', 'Gift vouchers Manage', 'For a lost or exposed code: the voucher gets a new code, and the old code and the old link to its page stop working at once. What is left stays. A printed card stops working too, and is left out of its batch\'s print files from then on, so the new code never goes to a print shop. The new code is emailed to the address on file (a gift waiting for its send date takes the new code when it goes; a voucher on hold sends it once it is taken off hold, unless its date has passed), and you don\'t see it. With no email address on file, or once the voucher has expired (no email goes for an expired voucher), it is shown to you once instead: it stays on screen until you tap I\'ve given it to them, and closing the voucher before that asks first. To have an expired voucher\'s new code emailed, extend it first. If someone added the voucher to their guest account on your website with its code from another email address, it comes off that account, so the new code never reaches whoever saw the old one; the person it is for sees it in their own account again, or adds it with the new code.'],
          ['Adjust', 'Owners and admins', 'Take value off or add it, with a reason: for a spend the till couldn\'t record or a correction. If you take off more than is left, it takes what is left and records the rest as lost. On an expired voucher, a spend found later comes out of what was left on it when it expired, so it is neither lost nor given back by a later extend. Nothing can be added to a voucher whose date has passed: extend it first. An item voucher can only be marked used, whole.'],
          ['Put on hold / Take off hold', 'Owners and admins', 'A voucher on hold can\'t be spent anywhere until it is taken off hold, for example during a card dispute. Its emails wait too, and go once it is taken off hold.'],
          ['Cancel voucher', 'Owners and admins', 'Takes what is left off it for good. The buyer gets no money back: to give it back on a website sale, refund the sale instead (the Sales tab). Give a reason and type CANCEL to confirm. It can\'t be undone. A voucher on a till order that is being paid (Waiting, already on the order) can\'t be cancelled here: take it off the order at the till, or cancel it once the order is closed.'],
          ['Forget a person', 'Owners and admins', 'Clears the buyer\'s or the recipient\'s details (name, email, and the message) here and on any other voucher with the same email, and every reason written in those vouchers\' history, the cancel reason too. Forgetting the buyer also clears every voucher of the same purchase, even with no email. The other person\'s details stay, unless they have the same email: then they are the same person, and the panel says so. The voucher keeps working. Type FORGET to confirm.'],
        ]}
      />
      <P>
        Each action asks you to confirm before it is done, and the voucher says when it is. If you close the voucher with
        a reason half typed, it asks first. Anonymising a customer in Customers also clears their
        details on any voucher they bought or were given, in the same way, and their emails waiting to be sent.
      </P>

      <H3>Voucher emails</H3>
      <P>
        A voucher sold with its recipient&apos;s email is emailed to them: the value or what it buys, who it is
        from, the message, the code, a QR code, a <strong>View your voucher</strong> button, the last day it can be
        spent, where it can be spent and the terms. A gift with a send date goes at 09:00 (the hour in Settings) on
        that day, in Head office&apos;s time; without one it goes straight away. The buyer can be sent a copy: when
        the voucher is emailed to someone else, the copy is a receipt with the voucher number, the value, the
        recipient&apos;s first name and the send date, but never the code, so a buyer can&apos;t spend a gift. A
        buyer who has no recipient email on the voucher gets the voucher itself.
      </P>
      <P>
        There are three emails, designed on the <strong>Emails</strong> page under Gift vouchers (Guest emails
        explains the designer), like the booking emails: <strong>Voucher sent as a gift</strong> (to the recipient, from the buyer),{' '}
        <strong>Voucher to its holder</strong> (bought for themselves, a new code, or Send again) and{' '}
        <strong>Buyer&apos;s receipt for a gift</strong>. Open them from the links under{' '}
        <strong>Voucher emails</strong> on the Settings tab. Each is one design for your whole group; until you save one, the built-in design is sent.
        Change the subject and the words, add pictures and buttons, and move the voucher&apos;s details block: on
        the first two it is the value on a card in your brand&apos;s colour, the code under Your code with its QR
        code and the keep-it-safe line, and the voucher&apos;s number, last day and where it can be spent; on the
        receipt it is the number, the value, who it is for, the send date and the last day, never the code. The
        subject can name your brand only ({'{brand}'}), never a person or the code.
      </P>
      <P>
        Besides the fields every guest email has (Guest emails, Text and fields), words in braces are filled in for
        each voucher: {'{holder_first_name}'} (the first name of whoever it is sent to), {'{from_name}'} (who it is
        from, on the recipient&apos;s emails only), {'{message}'}, {'{voucher_number}'}, {'{value_words}'} (what
        is on it, or what it buys), {'{value_left}'} (under the value: left of £60, once some is spent or added;
        empty until then), {'{expiry_words}'}, {'{valid_at}'}, {'{how_to_spend}'}, {'{terms}'}{' '}
        (the voucher&apos;s own terms, else the Terms in Settings) and {'{voucher_link}'} for its page. The receipt
        has {'{buyer_first_name}'}, {'{recipient_first_name}'}, {'{voucher_number}'}, {'{value_words}'},{' '}
        {'{send_date_words}'}, {'{send_line}'} (We&apos;ll email it to Sam on 15 May, or We&apos;ve emailed it to
        Sam), {'{expiry_words}'} and {'{terms}'}. A line whose word is empty for a voucher (no message, no From
        name) is left out of that email.
      </P>
      <P>
        Open a voucher to see its emails under <strong>Emails</strong>: each one waiting (with when it goes), sent, or
        not sent with the reason. A failed email is tried again over about ten hours, then left with its reason: fix
        the email address (Change recipient) or your venue&apos;s email settings, then tap <strong>Send again</strong>.
        A reason that names the email address shows it as s***@... only, and forgetting the person clears it.
        Emails go through your venue&apos;s email settings (the selling venue&apos;s, else your website&apos;s default
        venue&apos;s). They come from the <strong>From name</strong> in Settings; left empty, from that venue&apos;s
        email From name, else your brand name (Brand name in Website, Brand &amp; theme, else your account name). The
        voucher&apos;s page and its emails name your brand the same way; a printed card shows your logo, not your
        name. The recipient&apos;s email is
        used only to deliver the voucher: they aren&apos;t added to your customers or your mailing list.
      </P>

      <H3>The guest&apos;s voucher page</H3>
      <P>
        Each emailed voucher links to its own page on your website&apos;s address (yoursite/v/ and a long private
        link), which works even if your website isn&apos;t published. It shows your logo and colours, the voucher as
        you designed it, its code and QR code, what is left on it (for example £30 left of £50, or £60 left (sold for
        £50) once you have added to it; the emails say the same) or what it buys, the last day it can be spent, where it
        can be spent and a short history, with <strong>Print or save as PDF</strong> (one A4 sheet). Once a voucher is
        used, expired or cancelled, the page says so and no longer shows the code; on hold, it says so until it is
        taken off hold. A new code gives the voucher a new link. Search engines are told not to list these pages.
      </P>
      <P>
        The emailed links use your live website address, so guests can open their voucher while your website is in
        staging with a password: the page doesn&apos;t ask for it there. Only the staging address (staging- in front of
        your site&apos;s name) asks for the password, as it does for every page.
      </P>
      <P>
        The voucher&apos;s Emails section says whether its page has been opened, and how often. Treat this as
        approximate: some email apps open links themselves to check them, before the guest does.
      </P>

      <H3>Gift vouchers at the till and the kiosk</H3>
      <P>
        Guests can pay with a money voucher on a kiosk, for all of an order or part of it with a card for the rest,
        where a design&apos;s <strong>Where it is sold and spent</strong> lets its vouchers be spent on kiosks and the kiosk&apos;s design offers it
        (Self-order kiosks, Paying with a gift voucher). Printed cards and item vouchers are taken at the counter.
      </P>
      <P>
        Staff sell gift vouchers at the till, take them as payment and scan them on the order screen (Till, Gift
        vouchers at the till). A till without the internet can&apos;t look a voucher up: take one of your vouchers
        there as an <strong>Other voucher</strong> payment and settle it here (below). Behind the scenes:
      </P>
      <ul className="list-disc ml-5 space-y-2 text-sm text-muted-foreground leading-relaxed mb-4">
        <li>
          Taking a voucher sets its amount aside until the payment is on the check, so two tills, or two of your
          venues, can never spend the same value twice. An amount set aside and not used is freed after 2 hours at a
          till, or 30 minutes at a kiosk (24 hours once the kiosk&apos;s order is paid).
        </li>
        <li>
          A voucher a till is selling shows in the Vouchers list as <strong>Waiting</strong> until the check is paid,
          with its value &quot;when paid&quot; (£25 when paid): nothing is on it and it has no history until then, and
          opened it says which till is selling it. If the sale is taken off the check, the voucher is cancelled with
          nothing on it and the details typed for it are cleared; a printed card goes back to Not sold yet.
        </li>
        <li>
          A printed card with a value on it sells at that value, even after the design stops offering that amount.
          A printed card is sold only at venues that take its currency: a batch&apos;s cards are in Head office&apos;s
          currency.
        </li>
        <li>
          A till or kiosk that tries too many wrong codes can&apos;t look vouchers up for 10 minutes (a kiosk after 10
          wrong codes, a till after 30). A code that doesn&apos;t exist and one typed wrong get the same answer.
        </li>
        <li>
          Cancelling a voucher, putting it on hold or giving it a new code here also frees any amount a till had set
          aside on it, so the till&apos;s payment is refused. So does an <strong>Adjust</strong> that takes off more
          than the voucher would still cover: if a till has set aside £40 of £50 and you take £30 off, the £40 is
          freed and the till can take the £20 left. An adjust that leaves enough doesn&apos;t touch it.
        </li>
      </ul>

      <H3>When a voucher expires</H3>
      <P>
        A voucher can be spent all through its last day. Within a minute or two after that day ends, what is left on it
        is recorded as <strong>Expired</strong> in its history, and it can&apos;t be spent. A voucher with an amount
        set aside for a till&apos;s payment waits until that payment is on the check or the amount is freed.{' '}
        <strong>Extend</strong> brings back what expired. A refund that lands on an expired voucher (an online order
        or a till payment given back after its date) is recorded on it and leaves it expired; extending it brings back
        everything that lapsed, the refund too.
      </P>

      <H3>Settling an Other voucher payment</H3>
      <P>
        If the till couldn&apos;t reach the internet, staff can take one of your vouchers as an Other voucher payment.
        That spend isn&apos;t on the voucher yet, so it could be spent again elsewhere. Open the voucher, tap{' '}
        <strong>Adjust</strong> and pick the till&apos;s payment under <strong>Settles a till&apos;s Other voucher
        payment</strong>: its amount is taken off, and a payment can only be settled once. The list shows Other voucher
        payments from the last 60 days that haven&apos;t been settled.
      </P>

      <H3>Selling a voucher from the office</H3>
      <P>
        For vouchers paid for outside Macaroonie (a bank transfer, an invoice, a card terminal Macaroonie doesn&apos;t
        run, or cash at the office), tap <strong>Sell a voucher</strong> at the top of the Vouchers tab. Owners and admins with
        Gift vouchers Manage can do this. Pick a design that is on sale and sold from the office, an amount it sells for,
        how many (1 to 50), how it was paid and, for one voucher, who it is for. <strong>Who paid, a reference and a
        message</strong> opens the rest: who paid and their email, a reference, the name it is from and a message (on
        every voucher you sell). The button says what you are about to do, such as Sell 2 vouchers, £50: tap it, then
        confirm. If they can&apos;t be sold, the reason shows above the button.
      </P>
      <P>
        For one voucher with the recipient&apos;s email, it is emailed to them with its code, and you don&apos;t see
        the code. Pick <strong>Send it on</strong> to send it on a later day (from today to 12 months ahead): it goes
        at the hour in Settings on that day, and its expiry runs from that day, so a gift never arrives near the end
        of its life. With the buyer&apos;s email (under Who paid, a reference and a message) you can tick{' '}
        <strong>Email the buyer a copy</strong>.
      </P>
      <InfoBox type="warn">
        Vouchers without a recipient email show their codes once, straight after you sell them. Copy or print them
        then: afterwards the vouchers show the last 4 characters only, and closing asks before it takes them away. Whoever
        has a code can spend the voucher, like cash. Office sales
        count as sold by Head office and don&apos;t appear in a till day or Cash-up. Item vouchers carry their
        VAT when sold; if a dish&apos;s VAT has changed since the design was saved, selling one asks you to open the design
        and save it again.
      </InfoBox>

      <H3>Selling gift vouchers on your website</H3>
      <P>
        Guests buy a gift voucher on your website and pay by card (with Apple Pay or Google Pay where your Stripe account
        offers them) to your Stripe account, as online orders are paid. Set up your Stripe account first, right here
        in <strong>Gift vouchers → Settings → Card payments on your website</strong> (the same Your Stripe account card as
        in Online ordering setup and Card machines, so a group that sells only vouchers never needs Online ordering setup): Connect
        Stripe, or, when the platform has set your group to use its own Stripe account, add that account&apos;s keys
        (see Online Orders, Your own Stripe account). On your own account no platform fee is taken on voucher sales.
        Each design ticked <strong>Website</strong> under where it is sold, and on sale, is offered there, for one of its
        amounts or an amount the guest types in its range. One voucher per purchase: for the guest themselves, or for
        someone else with their name and email, a message, and a day to send it, from today to 12 months ahead (it goes
        at the hour in Settings on that day, and its expiry runs from that day). The guest can ask for a copy for
        themselves too: a receipt with the voucher number, the value and who it is for, never the code.
      </P>
      <P>
        Nothing is sold until the card payment goes through. The guest&apos;s bank may ask them to confirm it (3D Secure).
        Once it is paid the voucher is active, emailed to the person it is for (on its day), and the buyer becomes one
        of your customers, joining your newsletter only if they ticked the box themselves. The person it is for never
        becomes a customer. A guest signed in to their account while buying keeps the voucher on their account. A
        purchase not paid within 30 minutes is given up and its details cleared; if its payment still comes through
        after that, it is given straight back. If you cancel a voucher while it is still waiting for its payment, its
        details are cleared at once too, and a payment that comes after is given straight back, with the reason
        (its voucher was cancelled) on the sale. Your platform fee is taken as on online orders.
      </P>
      <P>
        To stop card fraud, one address can try to buy 5 times an hour, and one email can start 3 purchases in 24
        hours, paid or not (a declined card or a page left before paying counts too); after that the guest is asked to
        try again later. A purchase the guest gives up with <strong>Change something</strong> before trying a card on it
        doesn&apos;t count towards the 3, so fixing a typo on the Pay step never locks them out. If Stripe refuses to start the payment (for example the platform&apos;s Stripe key has changed),
        the guest is told vouchers can&apos;t be bought online just now, and the reason is kept on the cancelled voucher
        for you to see.
      </P>

      <H3>The gift voucher shop on your website</H3>
      <P>
        Your website has a built-in <strong>Gift vouchers</strong> page at <strong>/vouchers</strong> (for example
        yourname.macaroonie.com/vouchers). It works as soon as gift vouchers are switched on, even if your website isn&apos;t
        published yet: until it is, the page shows your logo and colours with the shop on its own. Once your website is
        published, the page uses your website&apos;s look, and you can design it like any other page in{' '}
        <strong>Website, Page builder, Pages, Gift vouchers</strong>: change its title and add anything around the shop. It
        can&apos;t be deleted, unpublished or moved, and it shows nothing while gift vouchers are switched off. Link to it
        from your menu or a button like any page. A website published before this update shows the standard page until
        you publish again.
      </P>
      <P>
        The <strong>Gift voucher shop</strong> block is on that page, and you can add it to any other page too (it is
        offered only while gift vouchers are on). The guest picks a design and an amount, chooses <strong>For someone
        else</strong> (their name and email, a message, and Now or a day to send it, with a receipt for themselves if
        they like) or <strong>For me</strong>, and sees the card change as they type. They sign in to their account,
        make one, or carry on as a guest, tick what they agree to (and the newsletter if they want it), then pay by card
        on the same page. The two ticks are in your words, with your names filled in (see What buyers agree to below),
        and under them is a link to your privacy page once your live website has one (a privacy page you make or
        rename shows there after you publish your website). A day to send it must be picked once <strong>On a day</strong> is chosen: a gift is never sent at
        once because its date was cleared. The confirmation says when and where the voucher goes (a gift for today
        bought before the sending hour says it goes at that hour); a guest who bought a voucher for themselves without
        an account is offered one with the same email, to keep it (a gift belongs to the person it is for, so it
        isn&apos;t offered then). The card they see is marked Sample, with a code of zeros: the real code is only ever in
        the voucher&apos;s email.
      </P>
      <P>
        On the Pay step, <strong>Change something</strong> gives that purchase up at once (its card payment is
        cancelled, so it can never be taken afterwards) and opens the form again; the next Continue starts a new one.
        If the card has gone through but the page loses touch with us before the confirmation, the guest sees that
        their payment went through and a <strong>Try again</strong> button, which only asks us again and never charges
        the card twice; Change something is gone by then. The voucher is emailed once the payment is confirmed either
        way, even if they close the page.
      </P>
      <P>
        Each sale keeps the words its buyer ticked and the privacy page they were pointed to. If you change what
        buyers agree to, or your newsletter sentence, while a guest has the shop open, their purchase stops before
        payment and shows the new words with both ticks cleared: they read them, tick again and carry on.
      </P>
      <DataTable
        head={['Block setting', 'What it does']}
        rows={[
          ['Heading', 'The title above the shop. Leave it blank for the title in Gift vouchers, Settings (Your website\'s gift voucher page).'],
          ['Words under it', 'A line under the title. Leave it blank for the line in Settings.'],
          ['Show the card', 'Each design\'s card, and the chosen one drawn as the guest fills the form in. Off: names and prices only.'],
          ['Width', 'Narrow, Boxed or Wide (the block\'s own setting: its Layout section keeps only the Boxed inset). From about 760 px across, the card sits beside the steps.'],
          ['Buttons and Boxes', 'The colours of the buttons and of the boxes round each step, from your website\'s colours. The words on a button are dark on a light colour and white on a dark one, in the page builder as on your website.'],
        ]}
      />
      <InfoBox type="info">
        The page also holds a <strong>Gift voucher balance</strong> block under the shop (below). What is sold, the
        cards and the prices are your designs (Designs tab, with Website ticked under where it is sold). Until Stripe is
        connected (Online ordering setup), guests see your vouchers with a note that they can&apos;t be bought online just now.
      </InfoBox>

      <H3>Checking what is left on a gift voucher</H3>
      <P>
        The <strong>Gift voucher balance</strong> block sits under the shop on the Gift vouchers page (on the page shown
        before your website is published too), and you can add it to any other page while gift vouchers are on. It has
        two tabs. <strong>Code and email</strong>: the guest types the voucher&apos;s code and the email it was sent to
        (their own if they bought it for themselves, or the email given for a printed card at the till) and sees what is
        left on it, until when it can be spent, where, and what it was spent on. A code on its own shows nothing: the
        code is what pays, like cash, so on the website it needs its email as well.
      </P>
      <P>
        Someone who bought a gift for another person can check it with their own email too, but sees less: until it
        has been sent, its value and where it is (the day it goes, on its way, or not sent, for example because it was
        cancelled or the email to them didn&apos;t go through: they are told to ask you to send it again); once sent,
        only whether it is active and until when, never what is left on it or where it was spent. A wrong code, a wrong email or a voucher not sold yet all get the same answer,
        &ldquo;We couldn&apos;t find a voucher with that code and email&rdquo;, so the page never tells anyone that a
        code is real. Names, emails and the message are never shown there.
      </P>
      <P>
        Guessing is stopped: after 10 wrong tries in an hour from one address, that address waits an hour; after 5
        wrong tries in a day on one code, that code can&apos;t be checked online for a day (it can still be spent);
        and after 200 wrong tries in an hour across your whole site, checking pauses for 15 minutes for everyone, and
        counting starts again after the pause. An address is kept only as a scrambled code, and cleared after a day. A
        guest who is told to try again later can ask you: the Vouchers tab finds a voucher by its number, the last 4
        characters of its code, or a name or email.
      </P>
      <P>
        <strong>My account</strong> (shown while guest accounts are open: your loyalty programme is on, or Offer guest
        accounts is ticked in Gift vouchers, Settings): the guest signs in with a code we email them, the same sign-in
        as the loyalty card and the shop. Their vouchers are there by themselves: every voucher sent to their email
        (a gift once it has been sent, never before its day, and never one cancelled before it went) and every one
        they bought for themselves. Each shows what
        is left, its expiry, where it can be spent and its history, with <strong>Show code</strong> for the code and QR
        to spend it at the till (while it can be spent) and a link to its page to print it. Gifts they bought for
        others, signed in, are listed under <strong>Gifts you sent</strong> with who they were for, the value, whether
        they have been sent (the day it goes, on its way, sent, or not sent and why), and whether they are active, never
        what is left on them. A voucher sent to another email
        of theirs is added with <strong>Add a gift voucher</strong>: its code and the email it was sent to. One added
        that way comes off the account when you give the voucher a <strong>New code</strong>, and is added again with
        the new code (sent to the email on file). The person who bought a gift can&apos;t add it to their own account. A voucher
        that was never sold (its purchase was given up, or you cancelled it while it waited for its payment) never
        shows on anyone&apos;s account or in the check. With your loyalty programme off, the guest&apos;s own details,
        their data download, Sign out and Delete my account are under the vouchers too. With it on, those are on the
        loyalty card, on your website&apos;s Loyalty page and the loyalty web app, as long as the Loyalty web app is on
        in Loyalty, Settings. With the programme on and its web app off, a guest has nowhere to see their details or
        delete their account themselves: if they ask, erase them in Loyalty, Members (or anonymise them in
        Customers), as below.
      </P>
      <P>
        When a guest deletes their account (or you erase it in Loyalty, or anonymise them in Customers), their own
        details come off their vouchers: as a buyer, their name, email and the message; as the person a voucher is
        for, their name and email. The other person on each voucher keeps theirs, so a gift they bought still reaches
        the person it is for and still works. A voucher they added with someone else&apos;s email only comes off their
        account: the name and email of the person it is for stay, and that person can still check it and add it.
      </P>
      <DataTable
        head={['Block setting', 'What it does']}
        rows={[
          ['Heading', 'The title above it. Leave it blank for Check a gift voucher.'],
          ['Words under it', 'A line under the title.'],
          ['My account tab', 'Off: only Code and email. It also shows only while guest accounts are open.'],
          ['Width', 'Narrow (the standard), Boxed or Wide.'],
          ['Buttons and Boxes', 'The colours of the buttons and the boxes, from your website\'s colours, the sign-in\'s too.'],
        ]}
      />

      <H3>The Sales tab</H3>
      <P>
        Purchases, newest first: the website&apos;s and the office&apos;s. Tap <strong>Website</strong> or{' '}
        <strong>Office</strong> to see only those. Each shows the amount, its state (Waiting for payment, Paid,
        Payment failed, Not paid, Refunded or Disputed) and the buyer. Purchases given up before they were paid
        (Payment failed, or Not paid: not paid in 30 minutes, or changed by the guest before paying) are left off so they don&apos;t push your paid sales down: choose{' '}
        <strong>Given up, never paid</strong> or <strong>Every sale, given up or not</strong> in the list beside those
        buttons to see them, or one state only. Vouchers sold at a till are on the Vouchers tab. The list shows 50 at a time; tap <strong>Show more</strong> for older ones. Open one to see what was
        bought and for whom, the card payment&apos;s Stripe reference (search for it in your Stripe dashboard), your
        platform fee, whether the buyer ticked the newsletter, its voucher (tap it to open it) and its refunds and card
        disputes. A sale that was never paid says so: its card payment reads Waiting for payment, Not paid or Payment
        failed, with no platform fee (none is taken until a card is paid), and its voucher reads Never sold once it is
        given up. A payment refunded straight away says why: it came after the sale was given up, after its voucher was
        cancelled, or its voucher couldn&apos;t be made active.
      </P>
      <P>
        To find an older sale quickly, search for its voucher on the Vouchers tab (by its number, name or email), open it
        and tap <strong>Open its sale</strong>. A change made to the voucher (a hold, a cancel) shows on its
        sale straight away.
      </P>
      <DataTable
        head={['Action', 'Who', 'What it does']}
        rows={[
          ['Refund', 'Owners and admins with Gift vouchers Manage', 'A website sale whose voucher was never spent: all of it goes back to the card it was paid with, the platform fee is given back too where one was taken (none is on your own Stripe account), and the voucher is cancelled. Give a reason, tap Refund, then confirm: a double tap only asks. A voucher that has been spent from can\'t be refunded: the sale says so in place of the Refund button (give the money back in your Stripe dashboard and cancel the voucher instead), and if it was spent or held at a till after you opened the sale, the refund is refused and the sale is read again to show why; an office sale was paid outside Macaroonie, so give that money back the way it was paid and cancel its voucher.'],
        ]}
      />
      <InfoBox type="warn">
        If a buyer disputes the card payment with their bank (a chargeback), the voucher is put on hold straight away:
        it can&apos;t be spent and its emails wait. Answer the dispute in your Stripe dashboard. If you win it, the
        voucher can be spent again; if you lose it, what is left on it is cancelled. Stripe has to send dispute events
        to Macaroonie for this: ask your platform admin if disputes don&apos;t show here.
      </InfoBox>

      <H3>Gift voucher designs</H3>
      <P>
        A design is something you sell. Tap <strong>New money voucher</strong> or <strong>New item voucher</strong>:
        a draft is added to your designs straight away and opens. Fill it in and press <strong>Save design</strong>;
        your changes are kept only when you save. A draft you don&apos;t want can be deleted. Drag the designs
        by their grip into the order buyers will see them in. Each design has:
      </P>
      <DataTable
        head={['Part', 'What it does']}
        rows={[
          ['Name', 'For you and on the website, for example Gift card.'],
          ['Kind', 'Money or Item. Changing it changes the card too: a card you never changed in the designer becomes the other kind\'s standard card (an item card made before What it buys grew a row counts too), and on a card you designed the Value block becomes What it buys on an item voucher, and back, so the card always says what the voucher is worth. Once a design has vouchers it keeps its kind: copy it to make the other.'],
          ['Status', 'Draft while you set it up, On sale when it can be sold, Retired when it is no longer sold. Vouchers already sold keep working. A design on sale is sold where you tick under where it is sold: on your website, at the till and from the office (Sell a voucher).'],
          ['Amounts', 'A money voucher: up to 8 fixed amounts (drag them into order), and if you like an amount the buyer types between a lowest and a highest. From £1 to £100,000.'],
          ['Price', 'An item voucher has one price.'],
          ['How long it lasts', 'From 1 to 60 months (12 unless you change it). It runs from when the voucher is sold, or from the day a gift is sent if that is later, so a gift never arrives near the end of its life. Months are counted on the selling venue\'s calendar: bought at 00:30 on 1 May, a 3-month voucher lasts to 1 August.'],
          ['Where it can be spent', 'Every venue (including ones you open later) or the venues you pick.'],
          ['Where it is sold and spent', 'Where it is sold: your website, the till, the office. Where it is spent: the till, the kiosk, online ordering. Printed cards and item vouchers are spent at the till only.'],
          ['Words', 'A description for the website, and terms (empty: the terms in Settings).'],
        ]}
      />
      <P>
        A draft shows what still stops it going on sale, for example &ldquo;Add an amount, or let buyers type one&rdquo;.
        A design with no vouchers can be deleted (it asks you to confirm); one with vouchers can only be retired.
      </P>
      <P>
        <strong>Copy</strong> makes a new draft from the design as it was last saved, so it waits until you have
        saved your changes. <strong>Undo changes</strong> beside Save design puts back what was saved. Leaving a design or
        the Settings tab with changes not saved (All designs, or the tabs at the top) asks first:{' '}
        <strong>Keep editing</strong> or <strong>Leave without saving</strong>. All designs, and deleting a design, go
        back to the list of designs. Reloading the page or closing the browser tab asks too.
      </P>
      <InfoBox type="warn">
        The menu and the search (Ctrl K) ask too. Your browser&apos;s Back button doesn&apos;t: leaving a design,
        the Settings tab or the card designer that way drops changes not saved. Save first.
      </InfoBox>

      <H3>Designing the voucher card</H3>
      <P>
        Each design has its own card: the front, and a back if you want one. The card is what is printed (a printed
        card, or a voucher printed at home or at the venue) and what the guest sees on their voucher&apos;s page. Open a
        design and look at <strong>The card</strong>: it shows the front and back with sample words. Tap{' '}
        <strong>Design the card</strong> to open the card designer (save your other changes first); with Gift
        vouchers View it reads <strong>Look at the card</strong>, and opens the designer to look only. The
        designer&apos;s <strong>The design</strong> button takes you back to the design. A design you
        made before the designer existed starts with the standard card: your logo, &ldquo;Gift voucher&rdquo;, the value
        (or what an item voucher buys), the QR code, the code and the expiry date on the front, and the terms, where
        it can be used and the voucher number on the back.
      </P>
      <P>
        The designer works like the menu print designer. Drag a block from the left onto the card, or tap{' '}
        <strong>+</strong> to add it. Tap a block to select it; then drag it to move it, or drag the blue corner to
        resize it, and blocks snap to the grid. The panel on the right sets the selected block&apos;s place (the
        Across, Down, Width and Height buttons are the easy way on a tablet), its font, size, colour, alignment and
        words. With nothing selected it sets the background. <strong>Front</strong> and <strong>Back</strong> switch
        sides; the amounts after <strong>Shown with</strong> change the sample amount. Nothing is kept until you tap{' '}
        <strong>Save the card</strong>; leaving with changes asks first. <strong>Make a copy of it</strong> and{' '}
        <strong>Take it off the card</strong> are at the foot of a block&apos;s panel.
      </P>
      <DataTable
        head={['Block', 'What it shows']}
        rows={[
          ['Value', 'The voucher\'s value, such as £50 (an item voucher\'s price). Empty on a printed card not sold yet, unless its batch has a fixed value: the till sets the value when it sells the card.'],
          ['What it buys', 'What an item voucher buys, such as Afternoon tea for two. Empty on money vouchers.'],
          ['Code and QR code', 'The voucher\'s own code and its QR, which the till scans. Whoever has the code can spend the voucher.'],
          ['Expiry date', '"Valid until 30 Nov 2027". A printed card not sold yet says how long it lasts from purchase.'],
          ['Where it can be used', 'All your venues, or the venues the design lists.'],
          ['Voucher number', 'The number staff look a voucher up by. It can\'t be spent with.'],
          ['Terms', 'The design\'s terms, else the terms in Settings.'],
          ['Who it is for, who it is from, message', 'For gifts: the names and message the buyer gives. Empty when there are none (printed cards, vouchers bought for yourself).'],
          ['Logo', 'Your logo from Brand & theme, solid or faded (Transparency).'],
          ['Picture', 'A picture from your Media library, solid or faded (Transparency).'],
          ['Text', 'Your own words. Tap one of the buttons under the box to put in what each voucher says for itself: {value}, {item}, {recipient}, {from}, {message}, {expiry}, {number} and {valid_at}.'],
          ['Line', 'A line across or down, thin, thick, dotted or dashed.'],
          ['Scratch-off panel', 'Where a print shop puts a scratch-off panel over the code and QR on printed cards. Its look is fixed (a grey dashed box); only its words and text size change.'],
        ]}
      />
      <P>
        <strong>Page setup</strong> sets the size (Card, the size of a bank card, for printed cards; A6, DL or A4 for
        vouchers printed at home or at the venue), landscape or portrait, the margin, the grid, the fonts and the
        colours; <strong>Use these</strong> puts them on the card. <strong>Bleed</strong> (3 mm unless you change it) is extra background round the card that a print
        shop cuts off, so the colour reaches the edge: keep it for printed cards, and take a background picture to the
        edge. On the card the red dashed line is where it is cut and the dotted line is the margin. Changing the page
        keeps blocks where they are and moves any that no longer fit back onto the card. <strong>Add a back</strong> puts
        the standard back on the card&apos;s own size and grid; <strong>Take the back off</strong> (on the back, with
        nothing selected) removes it, asking first when it has blocks.
      </P>
      <P>
        <strong>Use the brand</strong> (with nothing selected) takes the colours and fonts from{' '}
        <strong>Brand &amp; theme</strong>. Pictures come from your Media library: <strong>Pick a picture</strong> for a
        background, or a Picture block; with Gift vouchers Manage you can upload new ones there. Only your own Media
        library pictures can be used. A background set to <strong>Fill the card</strong> runs into the bleed, so keep
        what matters in it away from the edges; <strong>Fit inside</strong> shows all of it inside the card, as printed.
        A picture changed in the Media library&apos;s editor changes on the card too; one deleted from the library is
        left off the card, which says so, until you pick another. <strong>Preview</strong> shows both sides as they print,
        with the bleed if you like. The words are always a sample marked Sample: each voucher shows its own value,
        code, names and dates. The sample shows the design&apos;s first amount (an item voucher&apos;s price, or the
        lowest amount a buyer can type); a design with no amount yet shows £50 as a stand-in, and the design and the
        designer say so. An item voucher&apos;s card that shows what it buys, not its price, needs no stand-in.
      </P>
      <P>
        <strong>The value&apos;s size.</strong> With nothing selected, the panel on the right starts with{' '}
        <strong>The value</strong> (on an item voucher, <strong>What it buys</strong>) and its{' '}
        <strong>Text size</strong>: tap <strong>+</strong> or <strong>&minus;</strong> to go a size up or down, or pick
        one from the list, from 5 pt to 96 pt (the one marked standard is 24 pt for the value, 14 pt for what it
        buys). Tapping the value on the card shows the same control first. A bigger size needs a bigger block: the
        designer checks every amount the design can show, not only the sample (its highest amount, the most a guest can
        choose and the longest a guest can type, such as £199.99 under £200), and when one doesn&apos;t fit it says
        which, marks the block with a red line and says how: an amount too wide <em>doesn&apos;t fit on one
        line</em>, one cut off only at the bottom is <em>too tall for this block</em>. It offers two ways out, both
        measured on the card itself: <strong>Use 24 pt, which fits</strong> (the biggest size in the list at
        which every amount fits the block as it is; nothing else on the card moves) or <strong>Make the block
        fit</strong> (the smallest block that holds it and covers nothing else on the card, in grid squares: it tries
        every width up to the card&apos;s, so words that wrap onto too many lines get a wider block with fewer lines
        when that is smaller, or when a taller block wouldn&apos;t fit on the card; a block that would run off the card
        is moved back onto it). Only when every block that holds the words would cover another does it make the
        smallest of those, and the note says so first: move what it covers, which shows an orange outline. Only when no
        block on the card holds the words does it say the card hasn&apos;t room, and then only a smaller size helps. The value must fit on one line, so an amount that
        would break over two lines counts as not fitting. Without it the card would cut the value off when it is
        printed or shown to the guest. Every other block with words is checked the same way, with the same two ways
        out under its text size. The standard item card&apos;s What it buys block holds two lines at its standard
        14 pt, as a dish&apos;s name such as &ldquo;Pad Thai for two&rdquo; often takes; a card saved before keeps its
        block, and the red line shows when its words are cut: Make the block fit then makes it a row taller, clear of
        the QR code.
        The size you save is the one every copy of the card uses: the design&apos;s preview, the print page and PDF,
        the print shop&apos;s files, the guest&apos;s page and the website shop.
      </P>
      <P>
        <strong>The QR code&apos;s background.</strong> Select the QR code and pick its <strong>Colour</strong> (the
        code) and its <strong>Background</strong>: a <strong>Colour</strong> (white unless you choose another) for a
        square behind the code, or <strong>See-through</strong> (transparent) for no square, so the card&apos;s own
        colour shows round the code. The designer warns, in words, when the code may not scan: when the code and what is
        behind it are too close in colour, when the code is lighter than what is behind it (a white code on a dark card:
        many phones and tills can&apos;t read it), when a picture is behind a see-through code (the designer can&apos;t
        judge a picture), or when another block covers it. Blocks are drawn in the order they were added: a picture or
        logo added before the QR code sits behind it, and one added after it sits on top and covers it, whatever the
        code&apos;s background; a code with a background colour hides whatever is behind it. A selected block keeps
        its place too: its blue outline is drawn over the card, but a block on top of it still covers it, as it will
        print, and you can still drag it by its outline. You can still save it; print a proof and scan it with a phone
        first.
      </P>
      <P>
        <strong>A picture&apos;s transparency.</strong> A Picture block, the Logo and each side&apos;s background picture
        have a <strong>Transparency</strong>: select the block (for the background, close the block so the panel shows
        that side of the card, under Background) and tap <strong>+</strong> or <strong>&minus;</strong> to go 10% at a
        time, or pick one from the list.{' '}
        <strong>None (solid)</strong> is how every picture was drawn before; at 50% the picture is half as strong, with
        the card&apos;s colour showing through it, up to 90% for a faint picture behind the words. Only the picture
        fades: the words and blocks over it stay as they are. It shows the same everywhere the card is drawn: the
        designer, the design&apos;s preview, the print page and PDF, the print shop&apos;s files and A4 sheets, the
        guest&apos;s voucher page and the website shop.
      </P>
      <P>
        <strong>Pictures with see-through parts.</strong> A PNG, WebP, GIF or SVG saved with a see-through background
        (a logo or a cut-out) stays see-through wherever the card is drawn, on screen and in every print file: the
        card&apos;s colour, or the picture behind it, shows round it, with no white or black box. The Media library keeps
        your picture as you uploaded it. A JPG can&apos;t hold see-through parts, so a plain background in it (often
        white) shows as a box wherever something else is round it: a Picture block or the Logo on a card of another
        colour or over a picture, or a background picture set to <strong>Fit inside</strong> on a card of another
        colour. The designer says so then, under the picture: select the block, or for the background look under
        Background. It says nothing for a photo that fills the card (<strong>Fill the card</strong>: nothing of the card
        shows round it), a white-backed JPG on a white card, or a photo that runs to its edges. To show the card round
        it, save the picture again as a PNG with a see-through background (most design apps call it transparent),
        upload it and pick it (the logo in Brand &amp; theme), or give the card the colour of the picture&apos;s
        background, which the note shows. Fading the picture with its Transparency only makes the box fainter.
      </P>
      <InfoBox type="tip">
        Keep the QR code at least 15 mm across, dark on a light background, so tills and phones scan it easily. A red
        line along the bottom of a block means its words are cut off (for the value, at any amount the design sells):
        make it bigger or the text smaller. An orange outline means two blocks overlap (a scratch-off panel is meant
        to).
      </InfoBox>
      <P>
        A scratch-off panel shows as a dashed box in the designer and on samples. It is left out of the files sent
        to a print shop, which are told where it goes, and never prints on a voucher printed at home. Printed cards
        are spent at the till only, where staff see the card.
      </P>

      <H3>Printed cards</H3>
      <P>
        Printed cards are gift cards you have printed, to sell at the till: a stack by the till, or cards in a gift
        shop. Open the <strong>Printed cards</strong> tab and tap <strong>Make a batch</strong> (Gift vouchers Manage).
        Pick a design that is sold and spent at the till, give the batch a name (for you and the print shop, for example
        Christmas cards 2026), say how many cards (1 to 1,000) and whether the value is <strong>set at the sale</strong>{' '}
        (the till picks one of the design&apos;s amounts when it sells a card, and no value is printed) or{' '}
        <strong>printed on the card</strong> (one of the design&apos;s amounts, or one typed in the Other box when the
        design lets buyers type one: pick it before you make the cards). Each card gets its own code, QR code and
        voucher number, printed on the design&apos;s card. A batch can be made from a draft design, before it goes on
        sale; a retired design can&apos;t have new cards.
      </P>
      <P>
        A card is worth nothing until a till sells it: until then it is Not sold yet, owes nothing and can&apos;t be
        spent. Printed cards are sold and spent at the till only, where staff see the card, never online or on the kiosk.
        Tap a batch to see its cards, sold and not sold; tap a card to open it.
      </P>
      <DataTable
        head={['File', 'What it is for']}
        rows={[
          ['Print-shop PDF', 'For a print shop: a first page of print notes (not a card), then each side of each card on its own page at its trimmed size plus 3 mm of bleed, the front then the back, card by card. In parts of 100 cards. The notes tell the shop the size, the page order and where each scratch-off panel goes.'],
          ['The codes as a spreadsheet', 'A CSV file, for a print shop that prints the codes itself (a variable data run): each card\'s number, code, QR code text and value, one line a card.'],
          ['A4 sheets', 'For your own printer: as many cards as fit on an A4 sheet, with crop marks to cut along, and the backs on the next page so they land behind the fronts. How many depends on the card\'s size and which way it is turned: a standard card on its side fits 10 to an upright sheet (2 across, 5 down), an upright card fits 10 to a sheet on its side (5 across, 2 down), and a bigger card fewer. Print at actual size, on both sides, flipping on the side edge: the long edge for an upright sheet, the short edge for a sheet on its side. In parts of 100 cards.'],
        ]}
      />
      <InfoBox type="warn">
        The print files hold every card&apos;s code, so they are as valuable as the cards themselves: whoever has a code
        can spend the card once a till sells it. Only owners and admins with Gift vouchers Manage can download them, and
        every download is kept on the batch. Send them only to a print shop you have a contract with, and ask them to
        delete the files once the cards are printed.
      </InfoBox>
      <P>
        If your design has a scratch-off panel, the print shop covers the code and QR code with a scratch-off label, so
        nobody can read a card on the shelf; the notes say where it goes. If cards are lost or stolen, or a file went
        where it shouldn&apos;t, open the batch and tap <strong>Cancel the unsold cards</strong> (owners and admins, with a
        reason and the word CANCEL): every card not sold yet stops working for good, a card a till has just scanned to
        sell too, and the files can&apos;t be downloaded again (while a card is already on a till order that is being
        paid, the batch can&apos;t be cancelled: take it off the order, or cancel once the order is closed); the list of downloads stays on the
        batch. Cards already sold keep working. The files are made
        from the design&apos;s card as it is when you download them, so don&apos;t change the card while a print shop is
        working on a batch. Pictures on the card go into the files at the size they print at, so a photo straight from a
        phone is fine. A sold card given a new code is left out of the files, and the print notes say which.
      </P>

      <H3>Item vouchers and VAT</H3>
      <P>
        An item voucher covers chosen dishes: pick them (or whole sections, which also cover dishes added to them
        later), say how many it covers, and which order types it can be used on (none picked means any). At the till
        it takes the dish&apos;s own price off; options and upgrades are paid extra.
      </P>
      <P>
        An item voucher is charged VAT when it is sold, so its VAT must be known then. When you save, Macaroonie works
        the rate out from your live menus and tax rates, for every venue, till revenue stream and order type it can
        be used on, the way the till rings them up: a revenue stream whose own menus aren&apos;t live at a venue
        yet shows the venue&apos;s other menus at the till, so it counts too. The rate is shown on the design; you
        never type it. If its dishes pay different rates (for
        example afternoon tea at 20% eaten in and 0% taken away), the design can&apos;t be saved and the message says
        which dishes and where. Limit its order types (for example to Eat in), its venues or its dishes until there
        is one rate.
      </P>
      <InfoBox type="warn">
        Money vouchers carry no VAT when sold; the food they pay for carries its normal VAT. Item vouchers carry VAT
        when sold. Ask your accountant to confirm this is right for your business.
      </InfoBox>

      <H3>Switching gift vouchers on</H3>
      <P>
        In <strong>Settings</strong>, turn on <strong>Gift vouchers are on</strong> and tap{' '}
        <strong>Save settings</strong>. Vouchers need your website address (set in Website), because each
        voucher&apos;s page and the guest&apos;s account are served from it. Your website doesn&apos;t have to be
        published.
      </P>

      <H3>What buyers agree to</H3>
      <P>
        In Settings, <strong>What buyers agree to</strong> holds the sentence buyers tick before they pay. Leave
        it empty to use the sentence shown in grey, which names your Legal business name. You can write your own, up
        to 600 characters. Write <strong>{'{brand}'}</strong> for your brand name and{' '}
        <strong>{'{legal_name}'}</strong> for your Legal business name (Settings, Your business): the line under the box
        says what each becomes, and <strong>Buyers see</strong> shows the sentence as guests will read it. A misspelt
        name in braces, or a sentence over 600 characters, is pointed out under the box and can&apos;t be saved.
      </P>
      <P>
        A change applies to new purchases only: past sales keep the words their buyers ticked. The newsletter tick
        under it is your group&apos;s newsletter sentence, the one online orders show too: it is shown there as buyers
        see it, and you change it in Settings, Your business. It also says which privacy page the shop links to,
        or that there is none yet. The shop links only the privacy page your live website shows: make one in Website,
        Legal &amp; cookies, then publish your website. A website that isn&apos;t published, or is switched off, gives
        no link, and a privacy page made or renamed since you last published is linked once you publish again.
      </P>

      <H3>Gift voucher settings</H3>
      <DataTable
        head={['Setting', 'What it does']}
        rows={[
          ['Offer guest accounts', 'Guests can make an account while they buy, to keep their vouchers and check balances. It is the same account as your loyalty programme\'s and works with loyalty switched off.'],
          ['A new design lasts', 'How many months a new design starts with.'],
          ['What the till calls vouchers', 'The name on the till\'s Pay screen and on receipts.'],
          ['Terms', 'Shown on every voucher whose design has no terms of its own (up to 2,000 characters).'],
          ['Your website\'s gift voucher page', 'Its title and the line under it.'],
          ['What buyers agree to', 'The sentence buyers tick before they pay, with your names filled in (see above).'],
          ['Voucher emails', 'The sender\'s name and reply address, and the hour a gift sent later goes out on its date (09:00 unless you change it), in the selling venue\'s time. Left empty, the From name shows in grey, and says under it, what is used instead: your venue\'s email From name, else your brand name. An address that isn\'t an email is pointed out and can\'t be saved; leave it empty for your venue\'s email settings. The links to change the emails\' words are here too.'],
          ['Card payments on your website', 'Your Stripe account, with its own buttons (Save settings doesn\'t save it): connect Stripe, or add your own Stripe account\'s keys when the platform has set that up for your group. Owners and admins with Gift vouchers Manage can change it; anyone with View sees whether it is ready. A website sale paid on an account your group can\'t reach any more (it moved between Connect and its own Stripe account, or to another account of its own, or it was a test sale and the Stripe keys in use are live now: your own keys, or the platform\'s through Connect) can\'t be refunded from the Sales tab: it says where to refund it, and then you cancel its voucher. A Stripe account you unlinked or replaced through Connect still takes refunds from here.'],
        ]}
      />
      <P>
        A box holding more than it takes (the terms over 2,000 characters, the page title over 80, the From name over
        80) is pointed out under it, with how much to take out, and Save waits: nothing is cut short.
      </P>

      <H3>Reports on gift vouchers</H3>
      <P>
        Reports has a Gift vouchers part with five things to report on: Gift vouchers (every voucher sold, with its
        status, face value, what is left, where it was sold and when it expires), Gift voucher movements (everything
        sold, redeemed, given back, expired, put back, adjusted, cancelled and lost, on the day it happened, at the venue
        where it happened), Gift voucher purchases (bought on your website or sold from the office), Gift voucher
        designs, and Gift voucher liability (what you owe on vouchers as at the end of a period: today for Today).
        Vouchers sold on your website or from the office are Head office: they belong to no venue, so they show only with
        every venue picked. Nothing in a report shows a code, an email or a message.
      </P>
      <DataTable
        head={['Starter report', 'What it shows']}
        rows={[
          ['Outstanding vouchers', 'What you owe on vouchers by design, with the VAT already paid when item vouchers were sold and the value less it. Pick an earlier period to see what was owed at its end.'],
          ['Vouchers sold and redeemed by venue', 'Each venue\'s voucher sales at its till and what was redeemed there, less what was given back.'],
          ['Cross-venue voucher settlement', 'What each venue took on vouchers, by where they were sold: itself, another venue or Head office. What one venue took on another\'s vouchers is what they settle between them.'],
          ['Vouchers expiring in the next 30 days', 'Vouchers with value left that expire soon, soonest first.'],
          ['Expired voucher value by month', 'Value left on vouchers when they expired (breakage), and beside it what was put back by extending them.'],
          ['Website voucher sales', 'Purchases on your website week by week: takings, refunds and takings less refunds.'],
          ['Item vouchers redeemed', 'Item vouchers spent, by design: how many times and their value.'],
        ]}
      />

      <H3>Gift vouchers on Today and with Pepper</H3>
      <P>
        Today shows anyone who can see gift vouchers what needs a look: vouchers with value left expiring this week (a
        venue&apos;s own; those sold on your website or from the office on your main venue&apos;s Today), voucher emails
        that couldn&apos;t be sent, vouchers on hold because a card payment for them is disputed, and a till&apos;s Other
        voucher payments that name one of your vouchers and haven&apos;t been taken off it yet. A card about one voucher
        opens it; the expiring card with several opens the Vouchers tab on those expiring in the next 7 days. For a
        payment, an owner or admin adjusts the voucher and picks the payment, so it is taken off once; a dispute&apos;s
        hold is theirs too, so others see those cards but can&apos;t act on them. The emails, the disputes and Head
        office&apos;s expiring vouchers show on your main venue&apos;s Today only (the one your website books for),
        once.
      </P>
      <P>
        Pepper can find a voucher by its number (V and 8 digits), by the last 4 characters of its code with the
        buyer&apos;s or recipient&apos;s name, by a name or by a whole email; give you the totals; send a voucher&apos;s
        email again (Use); extend one (Manage); and cancel one (owner or admin, with a typed word on the card). Pepper
        never takes a voucher&apos;s code: if you type one in, it asks for the number instead. That includes a code in
        the reason you give for extending or cancelling, also one with a character wrong, missing or extra; a reason
        with numbers and dates in it, like &ldquo;Extended by 30 days&rdquo; or &ldquo;Lost in post 2026&rdquo;, is
        fine. Selling vouchers stays on the Gift vouchers page, where the codes are shown once.
      </P>

      <H3>Who can do what with gift vouchers</H3>
      <P>
        Gift vouchers have their own permission in Roles and access. View sees the vouchers, the designs, their cards and the
        settings, can open a card in the designer with Look at the card, and can&apos;t move or resize anything on a
        card. Use also sends a voucher&apos;s email again to
        the address on file. Manage changes designs, their cards and settings, can add pictures to the Media library
        for them, prints a voucher, makes batches of printed cards, and extends a voucher, changes its recipient or
        gives it a new code. Selling from the office, adjusting, putting on hold, cancelling, forgetting a person,
        downloading a batch&apos;s print files, cancelling a batch and refunding a website sale also need the owner or
        admin role. Owners and
        admins manage by default, operators use, viewers have none. A role your group made itself starts with what it
        has on Loyalty.
      </P>
    </section>
  )
}
