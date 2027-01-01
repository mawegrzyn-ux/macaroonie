// src/pages/help/loyalty.jsx
// The Help page's "Loyalty" section. Help.jsx gathers every file in this
// folder (except parts.jsx) and shows them by order, then id.
import { H2, H3, P, Mono, InfoBox, DataTable } from './parts.jsx'

export const id = 'loyalty'
export const label = 'Loyalty'
export const order = 350

// ── LOYALTY ────────────────────────────────────
export function Section() {
  return (
    <section id="loyalty" data-help="">
      <H2>Loyalty</H2>
      <P>
        Loyalty gives your guests points, stamp cards and rewards. They collect and spend them at
        every one of your locations that takes part: on the tills, the self-order kiosks and
        online ordering. Each guest has a card in a loyalty web app on your website, and can add it
        to Apple Wallet or Google Wallet. Open <strong>Loyalty</strong> in the menu, under Service. It
        has five tabs: <strong>Members</strong> (it opens here), <strong>Overview</strong>,{' '}
        <strong>Rewards</strong>, <strong>Stamp cards</strong> and <strong>Settings</strong>, which
        you set up once. The line under the title says how many members you have, or that loyalty is off.
      </P>
      <InfoBox type="info">
        Loyalty starts switched off. Nothing reaches guests until you turn on{' '}
        <strong>Loyalty is on</strong> in Settings and tap <strong>Save changes</strong>.
      </InfoBox>

      <H3>Switching loyalty on</H3>
      <P>
        <strong>Settings</strong> has five parts, side by side at the top: The programme, Where it
        works, Joining, The card and Phone wallets. In <strong>The programme</strong>, type{' '}
        <strong>The name guests see</strong> (for example Ware Club) and turn on{' '}
        <strong>Loyalty is on</strong>. <strong>What guests can do</strong> switches each part on or
        off on its own:
      </P>
      <DataTable
        head={['Part', 'What it does']}
        rows={[
          ['Points', 'Guests earn points on what they spend.'],
          ['Stamp cards', 'Buy a set number of dishes, or visit a set number of times, to fill a card.'],
          ['Spend points on rewards', 'Guests swap points for rewards from your list.'],
          ['Apple Wallet / Google Wallet', 'The card in the guest\'s phone wallet, with its balance kept up to date.'],
          ['Loyalty web app', 'Guests join, sign in and see their card at /loyalty on your website.'],
        ]}
      />
      <P>
        The first four parts save together: <strong>Save changes</strong> stays at the bottom as you
        move between them, and <strong>Undo changes</strong> puts back what was saved. If you leave
        with changes not saved, you are asked first. Phone wallets saves on its own.
      </P>

      <H3>Points and how they are earned</H3>
      <P>
        In Settings, The programme, under <strong>Points</strong>: <strong>What they&apos;re
        called</strong> (points, beans, stars), <strong>How guests earn them</strong> (how many for
        every £1, on orders of how much or more), an optional <strong>Welcome gift</strong> for
        joining, and <strong>When points run out</strong>: after how many months with nothing earned
        or spent the whole balance goes. Leave it empty and they never run out.
      </P>
      <P>
        Points are counted on what the guest paid: after discounts, without tips or service
        charge, and less any refund. A till order earns when its check is closed. An online order
        earns once it is paid, or collected if paid at the counter. A refund later takes back the
        points it covered, and an online order that is cancelled gives back any reward spent on it.
      </P>

      <H3>Where loyalty works</H3>
      <P>
        In Settings, <strong>Where it works</strong> has a row for Tills, Self-order kiosks and Online
        ordering, each with <strong>Earn</strong> and <strong>Spend rewards</strong>. Keep{' '}
        <strong>Every venue takes part</strong> ticked, or untick it and pick the venues. A venue
        left out doesn&apos;t offer loyalty on its tills, kiosks or online ordering, but its
        guests&apos; cards still work at the others.
      </P>

      <H3>Rewards</H3>
      <P>
        On the <strong>Rewards</strong> tab, tap <strong>Add a reward</strong>: <strong>Money off</strong>,{' '}
        <strong>Percent off</strong> or <strong>A free dish</strong> (pick which dishes or sections can
        be free, and the most it <strong>Takes off</strong> if you like). Tick{' '}
        <strong>Guests can buy it with points</strong> and say how many it costs; without the tick only
        a full stamp card or staff can give it. You can also set <strong>Where it can be used</strong>{' '}
        (tills, kiosks, online), the <strong>Smallest order it can go on</strong> and how long it lasts
        once someone has it. Drag the grips to set the order guests see. A reward that a member holds,
        that has been used or that a stamp card gives can&apos;t be deleted: open it and untick{' '}
        <strong>Guests can have it now</strong> instead.
      </P>

      <H3>Stamp cards</H3>
      <P>
        On the <strong>Stamp cards</strong> tab, tap <strong>Add a stamp card</strong>.{' '}
        <strong>Stamps come from</strong> either a stamp for each dish (pick the dishes or sections that earn one) or a stamp for each
        visit. Set the <strong>Stamps to fill it</strong>, the{' '}
        <strong>Most stamps from one order</strong> if you want a cap, and the reward{' '}
        <strong>A full card gives</strong>. A full card gives its reward to the guest to hold and
        starts again; stamps beyond a full card carry on to the next one. Stamp cards only count
        while they are switched on in Settings, The programme. Deleting a card takes the stamps guests
        have on it too: to stop it and keep them, open it and untick{' '}
        <strong>Guests collect stamps on it now</strong>.
      </P>

      <H3>How guests join and sign in</H3>
      <P>
        Guests use their card on your website&apos;s <strong>Loyalty</strong> page,{' '}
        <Mono>/loyalty</Mono>, and on the loyalty web app at{' '}
        <Mono>loyalty.macaroonie.com/your-web-address</Mono>. Set up your website address first
        (Website, Web address). The Overview tab shows both links. Guests type their email and get a
        six-digit code that works for 15 minutes; there is no password. A new guest then gives a
        name (and a phone number, if you ask for one in Settings, <strong>Joining</strong>) and must agree
        to the words in <strong>What guests agree to</strong>. The newsletter box is optional and
        never ticked for them. When your live website shows a Privacy page (after you publish it), the join form has a{' '}
        <strong>See our privacy policy</strong> link to it, and the link is kept with what the
        guest agreed to.
      </P>
      <P>
        Their card shows a QR code and member number, their points, stamp cards, rewards and
        history, and the Add to Apple Wallet / Add to Google Wallet buttons. Under{' '}
        <strong>Settings</strong> they can change their details and newsletter choice, download
        their data, get a new card code, or leave and delete their account. Guests can add the web
        app to their phone&apos;s home screen.
      </P>
      <P>
        Sign-in codes are emailed through your email settings (Guest emails, Settings): those of
        the location your website&apos;s booking widget uses when it has them, else those of the
        first location you added that has them. A location without email settings is passed over.
        With no email settings at any location, codes go from Macaroonie&apos;s own address. They
        come from that location&apos;s email <strong>From name</strong>, else your brand name.
      </P>
      <P>
        The email is <strong>Sign-in code</strong>, designed on the <strong>Emails</strong> page
        under Loyalty (Guest emails explains the designer), like the booking emails (<strong>Change the
        sign-in email</strong> on the Overview opens it). It is one design for
        your whole group, and the same email goes to members and to guests with an account only;
        until you save one, the built-in design is sent. Change the subject and the words, add
        pictures and buttons, and move the code block (the six-digit code in large type). The code
        block can&apos;t be taken out, and the subject can name only your brand, the programme or
        account, and the code.
      </P>
      <P>
        Besides the fields every guest email has (Guest emails, Text and fields), such as your{' '}
        {'{brand}'}, words in braces are filled in for each email: {'{account_name}'} (your
        programme&apos;s name, such as Thai Garden Rewards, or Thai Garden account for an account
        only), {'{what_words}'} (Thai Garden Rewards at Thai Garden, or your account at Thai
        Garden), {'{minutes}'} (how many minutes the code works for: 15) and {'{code}'}.
      </P>

      <H3>The words guests agree to</H3>
      <P>
        In Settings, <strong>Joining</strong> has three wording boxes:{' '}
        <strong>What guests agree to</strong>, <strong>The newsletter box</strong> and{' '}
        <strong>What guests agree to for an account only</strong>. Leave a box empty to use the
        words shown in grey. Each box takes your names: write <Mono>{'{brand}'}</Mono> for your
        brand name and <Mono>{'{legal_name}'}</Mono> for your Legal business name (Settings, Your
        business). The line above the boxes says what each becomes, and{' '}
        <strong>Guests see:</strong> under each box shows the words with your names put in.
      </P>
      <P>
        The names are the group&apos;s: your Brand name (Brand &amp; theme), or your account name
        while it is empty, never the name of a venue with a look of its own. A change to them shows at once on
        the loyalty app, the till&apos;s join form and the online ordering page; it doesn&apos;t
        wait for the website to be published. What a guest agreed to is kept with them as they saw
        it, names and all, so a later change doesn&apos;t change what they agreed to.
      </P>
      <P>
        An empty newsletter box uses your group&apos;s <strong>Newsletter sentence</strong> from
        Settings, Your business (or the sentence shown in grey there). Type your own words in the
        box only when loyalty should say something different.
      </P>
      <P>
        <strong>Save changes</strong> checks the three boxes first. A misspelt name in braces such as{' '}
        <Mono>{'{brnad}'}</Mono> is refused, and so are words over a box&apos;s limit (600
        characters for the two agreement boxes, 400 for the newsletter): Joining opens with the reason
        under the box, the count under each box turns red when it is too long, and your words are never cut
        short. Other words in braces, such as <Mono>{'{venue}'}</Mono>, are left as you typed
        them.
      </P>

      <H3>Joining at the till, or added by staff</H3>
      <P>
        On the till, open a check&apos;s actions and tap the programme&apos;s name, then{' '}
        <strong>Not a member yet?</strong>. Type their name and email (phone optional), read the
        words on screen to the guest, tick <strong>The guest agrees</strong> and tap{' '}
        <strong>Join and add to the check</strong>. Tick the newsletter only if they ask for it.
        Nothing is emailed to them: they see their card on your loyalty page by signing in with that email. In the office, <strong>Add a member</strong> on the Members
        tab does the same for a guest who asks in person: the words to read out are in the window, above{' '}
        <strong>The guest agreed to join</strong>.
      </P>
      <P>
        Someone who has an account only (see Guest accounts and gift vouchers, below) shows in the
        search with <strong>Account only: tap to join</strong>. Tapping them opens the join form
        with their name and email filled in: read the words to them and, if they say yes, tick and
        tap <strong>Join and add to the check</strong>. They join the programme with the welcome
        points, and this check earns once it is closed. A phone number you type, a name you
        correct and a newsletter yes they ask for are saved on their account; leaving the
        newsletter box empty never takes them off a newsletter they said yes to before. The same
        goes for <strong>Add a member</strong> in Members with an account only&apos;s email.
      </P>

      <H3>Loyalty on the till</H3>
      <P>
        On a check, open its actions and tap the programme&apos;s name. Scan the QR code on the
        guest&apos;s phone (a scanner or the camera), or search by email, phone, name or member
        number. An email has to be typed in full. Tap the member to put them on the check: their
        name shows in the check&apos;s header. Under <strong>Their rewards</strong>,{' '}
        <strong>Use</strong> puts a reward&apos;s discount on the check and{' '}
        <strong>Take off</strong> puts it back. Take their rewards off before removing the member.
        Points and stamps arrive when the check is closed.
      </P>

      <H3>Loyalty on the kiosks</H3>
      <P>
        On the kiosk&apos;s order page, guests tap <strong>Loyalty card</strong> and hold the QR
        code on their phone under the scanner, or use the camera. A kiosk is a public screen, so it
        finds members by their card only and shows just their first name. They can use rewards on
        the order, and the kiosk says what the order earns. A reward that no longer fits the order
        (a free dish taken out of the basket) is left off and says why. Guests who aren&apos;t
        members can scan a code on the screen to join on their phone. Starting again takes the
        card off.
      </P>

      <H3>Loyalty in online ordering</H3>
      <P>
        At checkout, guests first choose <strong>How would you like to order?</strong>:{' '}
        <strong>Sign in or join</strong> your programme (it says what the order earns) or{' '}
        <strong>Continue as a guest</strong>. The rest of checkout shows once they have chosen.
        Members sign in with the same emailed code as the web app, or join there and then; their
        name, email and phone fill in Your details. Signed in, they see their points and what the
        order earns, and can tap <strong>Use</strong> on their rewards. A guest who chose to order as
        a guest isn&apos;t asked again on that visit and can still tap{' '}
        <strong>Sign in or join instead</strong>. A guest already signed in on your website or the
        web app skips the question. <strong>Not you? Sign out</strong> clears the details the card
        filled in and asks again.
      </P>

      <H3>The Loyalty page on your website</H3>
      <P>
        Page builder, <strong>Pages</strong> (in the builder&apos;s menu) always lists <strong>Loyalty</strong>, your
        loyalty page at <Mono>/loyalty</Mono> (marked <em>Built in</em> on All pages), the address on receipts,
        kiosks and wallet cards. Design it like any other page: it holds the{' '}
        <strong>Loyalty card</strong> block, and you can add a heading, text or photos around it.
        You can rename it, but it always stays at <Mono>/loyalty</Mono>, stays published and
        can&apos;t be deleted. It shows only while loyalty and its web app are switched on; at other
        times the address says loyalty isn&apos;t open.
      </P>

      <H3>The Loyalty card block</H3>
      <P>
        The <strong>Loyalty card</strong> block is the guest&apos;s own card on your website.
        Signed out, it shows the programme&apos;s name, how points and stamps are earned and the
        email sign-in or join. Signed in, it shows their QR card with their points and member
        number, stamp cards, rewards, wallet buttons, and the History, Vouchers and Settings tabs
        (Vouchers while gift vouchers are switched on: see Gift vouchers on the guest&apos;s card,
        below). It is on the Loyalty page and can go on any other page too. In its settings you can
        set a heading (empty: the programme&apos;s name, shown until they sign in; a heading of your
        own shows on the card too), the words above the sign-in, which parts show (How it works,
        Stamp cards, Rewards, Wallet buttons, History tab, Vouchers tab, Settings tab), the width
        (Narrow, Normal, Wide), the button and box colours, and the card&apos;s colours (as usual: the
        ones set in Loyalty, Settings, The card). In the builder the block is your site&apos;s own card in a frame (see
        Live blocks in the page builder): tap <strong>Signed out</strong> or{' '}
        <strong>Signed in (sample)</strong> above it to see it as guests first see it, or as a sample
        member (with a sample gift voucher on the Vouchers tab while vouchers are on). Signing in on one block (or at checkout) signs the guest in on every block on that
        browser.
      </P>

      <H3>The Loyalty website block</H3>
      <P>
        In the page builder, add the <strong>Loyalty</strong> block to any page. It shows the
        programme&apos;s name, how points and stamps are earned, the three cheapest rewards and a
        button to <Mono>/loyalty</Mono>. In its settings you can change the heading, text and
        button words, hide the rewards, and pick Banner or Card and colours. The block hides itself
        while loyalty or the web app is switched off.
      </P>

      <H3>Wallet cards</H3>
      <P>
        Cards use Macaroonie&apos;s Apple Wallet and Google Wallet accounts and your brand&apos;s
        colours (change them in Settings, <strong>The card</strong>). Switch each wallet on in Settings,
        The programme. An owner or admin can use your own accounts instead in Settings,{' '}
        <strong>Phone wallets</strong>, <strong>Use our own account</strong>: for Apple your
        Pass Type ID, Team ID, pass certificate, private key and Apple&apos;s WWDR certificate;
        for Google your issuer ID and a service account key file. A wallet card&apos;s balance
        updates within about a minute of a change.
      </P>
      <H3>Card looks members pick</H3>
      <P>
        In Settings, The card, <strong>Looks members can pick</strong> offers up to eight looks for the card, each a
        name and its background, words and highlight colours. <strong>Add a look</strong> starts from a ready-made
        one you can change; drag them into the order members see. Members then choose a look for their own card in
        the loyalty app&apos;s <strong>Settings</strong> (or keep <strong>Standard</strong>, the card&apos;s colours
        above), and their card shows it in the app, on your website and in Apple and Google Wallet. Take a look away
        and the members who picked it go back to the standard look. With no looks set, members see no choice.
      </P>

      <H3>Members</H3>
      <P>
        On the <strong>Members</strong> tab, type a name, an email, a phone number or a member number in
        the box at the top. Each person shows what they have, whether their card is Active, how often
        they have been and when. <strong>Filter and sort</strong> shows only closed members, people who
        get the newsletter or one tag, puts them in another order, and has{' '}
        <strong>Download this list</strong> (a spreadsheet). Tap someone to open them:
      </P>
      <DataTable
        head={['Button', 'What happens']}
        rows={[
          ['Add or take off points', 'Say how many and why: it waits until both are there. It shows in their history.'],
          ['Give a reward', 'Puts a reward on their card, with a note if you like. Take it back removes one they haven\'t used.'],
          ['Put it back', 'For a reward taken out on a till or kiosk and never used: the points or the reward return.'],
          ['Change their details', 'Name, email, phone, tags and notes for staff only.'],
          ['Take off the newsletter', 'Stops it. Only the guest can ask for it again.'],
          ['New card code', 'The old QR code and wallet cards stop working. Use it for a lost phone, or when someone else has a photo of theirs.'],
          ['Close membership', 'Their card stops working on tills and kiosks and they are signed out of the web app. What they have is kept: Open the membership again undoes it. If they come back on the web, joining gives them their card back; making an account for gift vouchers only gives them an account only.'],
        ]}
      />
      <P>
        Each of these asks, or opens a window, before anything changes.
      </P>
      <P>
        Two permissions in Roles and access control this: <strong>Loyalty</strong> (the
        settings, rewards and stamp cards) and <strong>Loyalty members</strong> (the members list, which
        holds personal data).
      </P>

      <H3>Guest accounts and gift vouchers</H3>
      <P>
        A guest&apos;s loyalty card is also their account with you. Gift vouchers use the same
        account, so guests keep and check their vouchers with it (see Gift vouchers on the
        guest&apos;s card, below). Vouchers can open guest
        accounts while the loyalty programme is off: guests then sign in with the same emailed
        code and make an <strong>account only</strong>, agreeing to the words in{' '}
        <strong>What guests agree to for an account only</strong> (Settings, Joining; see The
        words guests agree to, above).
      </P>
      <P>
        An account only has no card, no QR code and no points: their account page has two tabs,{' '}
        <strong>Vouchers</strong> (their gift vouchers, while gift vouchers are on) and{' '}
        <strong>Settings</strong> (their details, their data download and Delete my account). It
        is at{' '}
        <Mono>loyalty.macaroonie.com/your-web-address</Mono>, and works without a published
        website. Your website&apos;s own <Mono>/loyalty</Mono> page stays the programme&apos;s, and
        is closed while the programme is off. With the programme off, tills don&apos;t look anyone
        up.
      </P>
      <P>
        When the programme is on, someone with an account only is asked to join when they sign
        in (<strong>Join</strong>, on the programme&apos;s own words), at the till when staff find
        them, or in Members. They earn nothing until they join, and nothing for anything they
        bought before joining: a check closed (or an online order placed) before they joined
        gives no points, even if it is refunded or changed later. Joining gives the welcome points
        once. To earn for today&apos;s visit, join them before the check is closed, or put them on
        the check after joining.
      </P>
      <P>
        In <strong>Members</strong>, they are marked <strong>Account only</strong>, and under Filter
        and sort <strong>Members and accounts</strong> can show In the programme or Account only. The
        Overview&apos;s member figures and the Members joined report count people in the
        programme only. Open one to see when they made the account and what they agreed to, and{' '}
        <strong>Join</strong> them once they agree in person (tick The guest agreed to join, then{' '}
        <strong>Yes, join them</strong>). Points
        and rewards can&apos;t be given to an account only until they join.
      </P>
      <P>
        The Overview says how many guests have an account only; <strong>See them in Members</strong>{' '}
        opens the list on Account only. The list&apos;s count tells members and accounts only
        apart. A report on Loyalty members counts the same way: <strong>Members</strong>,{' '}
        <strong>Points held</strong> and the other member figures count people in the programme,
        and <strong>Accounts only</strong> counts the rest. The rows behind a Members joined by
        week bar show when each joined the programme, the day the bar counts them by.
      </P>
      <P>
        A closed membership that makes an account again on the account&apos;s words (for gift
        vouchers) is an account only, like anyone else: no card, nothing earned, and it is asked
        to join. The points of the old membership wait on the account, out of sight, and come back
        if they join again. A refund on a check from the old membership still takes its points
        back.
      </P>

      <H3>Gift vouchers on the guest&apos;s card</H3>
      <P>
        While gift vouchers are switched on (Gift vouchers, Settings), a guest&apos;s card has a{' '}
        <strong>Vouchers</strong> tab: on your website&apos;s Loyalty page and any Loyalty card
        block (unless you untick <strong>Vouchers tab</strong> in the block&apos;s settings), and in
        the web app at <Mono>loyalty.macaroonie.com/your-web-address</Mono>. Someone in the
        programme sees My card, History, Vouchers and Settings; someone with an account only sees
        Vouchers and Settings.
      </P>
      <P>
        Vouchers lists every gift voucher sent to the email they signed in with (a gift once it has
        been sent, never before its day) and those they bought for themselves: what is left (or
        Ready to use for an item voucher), until when it can be spent, where, and its history
        behind <strong>History</strong>. <strong>Show code</strong> shows the code and its QR code
        to spend it at the till, with a link to the voucher&apos;s own page to print it; it hides
        again when they leave the tab. <strong>Gifts you sent</strong> shows each gift they bought
        for someone else on your website while signed in, with the person&apos;s first name, when it is sent, whether it is active and
        until when, never what is left. <strong>Add a gift voucher</strong> takes a voucher sent to
        another email of theirs, with its code and that email (wrong tries count against the same
        limits as the balance check on your website). Only the first name of the person a gift is
        for shows: never the rest of their name or their email, the buyer&apos;s name, or the
        gift&apos;s message. The only email on the tab is the guest&apos;s own.
      </P>
      <P>
        The same vouchers show on your Gift vouchers page&apos;s <strong>My account</strong>. With
        the programme on but its web app off, there is no Loyalty page or web app, so guests see
        their vouchers there.
      </P>

      <H3>Members&apos; data and GDPR</H3>
      <P>
        <strong>Download their data</strong> gives a member&apos;s details and full history as a
        file. <strong>Erase this member</strong> (owner or admin, type ERASE) clears their name,
        email, phone, notes, tags and consents, stops their card and wallet cards, and cancels
        rewards they hold. The points history stays, without anything that names them, so your
        figures still add up. Guests can do both themselves in the web app. Anonymising a customer
        on the Customers page also erases their loyalty membership.
      </P>
    </section>
  )
}
