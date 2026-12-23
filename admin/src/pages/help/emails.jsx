// src/pages/help/emails.jsx
// The Help page's "Guest emails" section. Help.jsx gathers every file in this
// folder (except parts.jsx) and shows them by order, then id.
//
// It describes the designer in general terms and names no email of its own:
// each area's Help names its emails and their fields (Managing Bookings >
// Booking emails for the table booking emails), so this section never lags a new one.
// Fields are written as string expressions ({'{guest_name}'}): in JSX text a
// brace is code (CLAUDE.md rule 23).
import { H2, H3, P, Mono, InfoBox, DataTable } from './parts.jsx'

export const id = 'emails'
export const label = 'Guest emails'
export const order = 440

// ── GUEST EMAILS ──────────────────────────────────
export function Section() {
  return (
    <section id="emails" data-help="">
      <H2>Guest emails</H2>
      <P>
        The emails guests get from you are designed on one page, <strong>Emails</strong> in the
        menu. You build each email from blocks (headings, text, pictures, buttons, the
        email&apos;s details), put one look round all of them (your logo at the top, your details at
        the foot), and see the email exactly as it will be sent before you save. Every email is made
        to work in Gmail, Outlook, Apple Mail and phone mail apps, in light and dark mode, and goes
        with a plain-text copy for mail apps that don&apos;t show pictures or colours.
      </P>
      <P>
        The page opens on a list of them, under a heading for what they are about (Table bookings
        first). Each one&apos;s own Help section says when it goes
        and which fields it has: for the table booking emails, Managing Bookings &gt; Booking emails.
      </P>

      <H3>Changing what an email says</H3>
      <ol className="list-decimal ml-5 space-y-2 text-sm text-muted-foreground mb-4">
        <li>
          Go to <strong>Emails</strong> in the menu (Brand &amp; web). Each email shows how it reads in the
          inbox, and whether it has <strong>Your own words</strong> or the <strong>Standard words</strong>.
        </li>
        <li>
          Tap one, <strong>Booking confirmed</strong> say. The email is on the right as the guest gets it; what
          it says is on the left.
        </li>
        <li>
          Change its subject, its inbox line or any part of it, and watch it change on the right.
          Then press <strong>Save changes</strong>. Nothing is saved until you do: the bar says{' '}
          <strong>Not saved yet</strong>, then <strong>Saved</strong>.
        </li>
        <li>
          <strong>Send a test</strong> sends what is on the screen to your own inbox, so you can see it
          in your own mail app before guests do.
        </li>
      </ol>
      <P>
        Every email works without any of this: until you save words of your own, guests get the standard
        ones, sent for you from Macaroonie&apos;s account.
      </P>

      <H3>What the list tells you</H3>
      <ul className="list-disc ml-5 space-y-1.5 text-sm text-muted-foreground mb-4">
        <li>
          <strong>Whose words</strong>: Standard words, Your own words (every venue sends them), or{' '}
          <strong>Own words at Soho</strong> when a venue has its own. <strong>Show the words sent at</strong>{' '}
          shows the list for one venue.
        </li>
        <li>
          <strong>What isn&apos;t going out</strong>: <strong>Not sent at Soho</strong> on the booking reminder where
          reminders are switched off, and a red line at the top when a venue&apos;s own email service isn&apos;t set up,
          with <strong>Set it up</strong>. With more than 12 venues, pick one to see this.
        </li>
        <li>How many failed in the last 7 days at every venue, tests included. <strong>See which, and why</strong> opens them on Emails sent.</li>
        <li>A part of the work that is switched off for your group, such as Gift vouchers, says so.</li>
        <li>
          <strong>The look</strong>, at the end, is what goes round every email: your logo at the top, your
          details at the foot, and the fonts.
        </li>
      </ul>

      <H3>The 3 tabs</H3>
      <DataTable
        head={['Tab', 'What it does']}
        rows={[
          ['Emails', 'The list. Tap an email to change it, for the whole group or one venue. See it on a computer or a phone, in light or dark, or as words only, and send yourself a test.'],
          ['Settings', 'For the venue in the bar at the top: who its emails come from, when the booking reminder goes, and what guests can do from their booking email. The service that sends them and your logo in the inbox are behind one button at the end. Keys and passwords are stored encrypted and never shown again: a saved one shows as "Saved, ends 1a2b". Leave the box empty to keep it, type a new one to replace it, or press Remove (then Save changes) to take it off.'],
          ['Last 50 sent', 'The newest 50 emails from every venue, tests included. Emails sent, in the menu, has the older ones and says why any failed.'],
        ]}
      />

      <H3>One venue&apos;s own words</H3>
      <ul className="list-disc ml-5 space-y-1.5 text-sm text-muted-foreground mb-4">
        <li>
          <strong>Whose words</strong>, at the top left of an email, says which it has. With{' '}
          <strong>Every venue</strong> under Sent at you change your group&apos;s words, which every venue
          without its own sends. Pick a venue there to see what it sends: its own words, your group&apos;s
          or the standard ones.
        </li>
        <li>
          <strong>Give Soho its own words</strong> copies what the venue sends into the editor. Change it and
          press Save changes: they are that venue&apos;s own, and the other venues keep theirs.
        </li>
        <li>An email that is the same at every venue has no list of venues, and says so.</li>
        <li>
          Tap the email&apos;s name at the top to go straight to another, or the arrow for the list. The address
          keeps the email and the venue, so a link from another page (or a bookmark) opens that email.
        </li>
        <li>
          With changes not saved, going to another email, another venue, the list or another page
          asks <strong>Leave without saving?</strong>: <strong>Keep editing</strong> or{' '}
          <strong>Leave without saving</strong>.
        </li>
        <li>
          From 1015 px wide the words are on the left and the email on the right. On a narrower
          screen <strong>Change it</strong> and <strong>See it</strong> show one at a time.
        </li>
      </ul>

      <H3>Blocks</H3>
      <P>
        <strong>In the email</strong> lists its blocks, top to bottom. Tap a block to open its settings under it. Drag
        the grip at its left (always shown) to move it, or use <strong>Move to</strong> in its
        settings. <strong>Add a block</strong> at the foot of each list offers the blocks that can go
        there. <strong>Delete</strong> asks first. An email holds up
        to 40 blocks, counting those inside sections.
      </P>
      <DataTable
        head={['Block', 'What you can set']}
        rows={[
          ['Section', 'One or two columns side by side, each a list of blocks of its own: drag blocks into and out of them. A background (a brand colour, a colour of its own, or none) and the space round it (None, Small, Medium, Large). A column takes headings, text, pictures, buttons, dividers, space and logos, never another section, the Details or the Footer. On a phone the two columns sit one above the other.'],
          ['Heading', 'One line, fields allowed, in Large, Medium or Small, lined up left, centre or right, in a brand colour or one of its own.'],
          ['Text', 'Rich text (see Text and fields), Normal or Small, in the Text or Muted colour, lined up left, centre or right.'],
          ['Picture', 'From the Media library, or an https:// address: PNG, JPEG or GIF (mail apps can\'t show SVG, and Outlook can\'t show WebP). Words for the picture (read out to people who can\'t see it, and shown where a mail app blocks pictures), full width or a width in pixels (40 to 600, never wider than its column), lined up, and a link.'],
          ['Button', 'Its words (fields allowed) and a link: one of the email\'s link fields, or an address you type. Filled or Outline, a colour, lined up or full width. The words are black or white, whichever reads on the colour.'],
          ['Divider', 'A line in a colour, thin or thick, with small or medium space round it.'],
          ['Space', 'Empty space, 8 to 48 px.'],
          ['Details', 'The email\'s own details, drawn as that email needs them (for a booking: the date, time, guests and reference), with an optional heading and the email\'s own switches (for a booking: Show the table, Show the guest\'s notes). One at most, in the email itself, never in a column. Some emails can\'t be saved without it.'],
          ['Logo', 'Your logo from Brand & theme, 120, 160 or 200 px wide, lined up, linked to your website or not. Mail apps can\'t show an SVG or WebP logo: give the block a PNG of its own, or your brand name is written instead. Pick a logo with its own background so it shows in dark mode.'],
          ['Footer', 'Words of your own (rich text), with the legal lines from Settings > Your business and a Privacy policy link, each on or off.'],
        ]}
      />
      <P>
        A colour is one of your brand&apos;s, from <strong>Brand &amp; theme</strong> (Primary is its Main colour,
        Accent, Text, Muted, Border, Card, Outer), or one of its own. Pick a brand colour and a change
        in Brand &amp; theme changes every email with it; a venue with a look of its own gets its own
        colours. The font is Arial, the one every mail app has, unless the look asks for your brand&apos;s.
      </P>

      <H3>Text and fields</H3>
      <P>
        A text or footer block has a small toolbar: <strong>Bold</strong>, <strong>Italic</strong>,{' '}
        <strong>Underline</strong>, <strong>Large heading</strong>, <strong>Small heading</strong>,{' '}
        <strong>Bullet list</strong>, <strong>Numbered list</strong>, <strong>Link</strong> and{' '}
        <strong>Insert field</strong>. That is all a text can hold: colours, sizes, lining up and
        pictures belong to the block, so the email looks the same in every mail app. Pasted text keeps
        only what the toolbar could have made.
      </P>
      <P>
        A <strong>field</strong> is a value filled in for each guest, written in braces, for
        example <Mono>{'{guest_name}'}</Mono>. In a text, Insert field adds one as a chip showing
        its name, and typing <Mono>{'{guest_name}'}</Mono> turns into the chip as you type the
        closing brace, when the email has that field. In a one-line box (the subject, the inbox line,
        a heading, a button&apos;s words) a field is written in braces; the <strong>Field</strong>{' '}
        button beside the box puts one where the cursor is. For a brace itself, type two:{' '}
        <Mono>{'{{'}</Mono> or <Mono>{'}}'}</Mono>.
      </P>
      <P>
        The Field picker lists the email&apos;s own fields (a booking&apos;s date, time, guests and
        manage link, for example), then the ones every email has:
      </P>
      <DataTable
        head={['Field', 'What it is']}
        rows={[
          ['{brand}', 'Your brand name (Brand & theme, else the account name).'],
          ['{legal_name}', 'Your company\'s legal name (Settings > Your business, else the brand name).'],
          ['{year}', 'This year, for a copyright line.'],
          ['{site_link}', 'Your website\'s address (a link field).'],
          ['{privacy_link}', 'Your privacy policy page (a link field).'],
          ['{venue_name}', 'The venue\'s name (emails about one venue). Listed as Venue name.'],
          ['{venue_address}', 'The venue\'s address (emails about one venue).'],
          ['{venue_phone}', 'The venue\'s phone number (emails about one venue).'],
          ['{venue_email}', 'The venue\'s email address (emails about one venue).'],
        ]}
      />
      <ul className="list-disc ml-5 space-y-1.5 text-sm text-muted-foreground mb-4">
        <li>
          <strong>Links</strong>: pick the words, then <strong>Link</strong>. A row opens under the
          toolbar with the email&apos;s link fields first (such as the manage link), then a box to type
          an address (https://, mailto: or tel:). Anything else is refused. Button and picture links
          work the same way.
        </li>
        <li>
          <strong>Empty fields</strong>: some fields are often empty (a guest&apos;s notes, a table not
          given yet). A paragraph, list item, heading or button holding one of those is left out of
          that guest&apos;s email when it is empty, so no line ends in nothing.
        </li>
        <li>
          A guest&apos;s words are always printed as they typed them: a name with brackets, braces or
          a web address in it is never turned into a link or a field.
        </li>
      </ul>

      <H3>Problems the designer points out</H3>
      <P>
        The designer checks the email as you type. A problem in the subject or inbox line shows under
        that box; a block&apos;s problems show at the top of its settings when you open it, and its row
        in the list carries a red (problem) or amber (warning) mark. The same checks run when you
        save, preview or send a test, so what saves is what guests get. An email over 90 KB is only
        known once it is drawn: the warning shows above the email, under its inbox line.
      </P>
      <DataTable
        head={['Kind', 'Examples', 'What happens']}
        rows={[
          ['Problem', 'A field the email doesn\'t have ("{gest_name} isn\'t a field in this email"); a link field where words go, or a words field as a link; a link that isn\'t an address; a picture that isn\'t https, isn\'t PNG, JPEG or GIF, or is another group\'s upload; an empty subject; the Details missing where the email needs it, or two of them; a section in a column; too many blocks.', 'Save changes stays off until it is put right. The email on the right stays as it was before the last change.'],
          ['Warning', 'A picture with no words for it; a button with no link; a logo mail apps can\'t show; an email over 90 KB (Gmail cuts emails over 102 KB short; shown in the preview); a field the email should have, left out (a booking email with no manage link: guests couldn\'t change or cancel).', 'Shown, but the email can be saved.'],
        ]}
      />

      <H3>Subject and inbox line</H3>
      <ul className="list-disc ml-5 space-y-1.5 text-sm text-muted-foreground mb-4">
        <li><strong>Subject</strong>: up to 200 characters, fields allowed. It arrives as you typed it (&quot;Fish &amp; Chips&quot; stays Fish &amp; Chips).</li>
        <li><strong>Inbox line</strong>: up to 150 characters, the quiet line most inboxes show after the subject. Left empty, the inbox shows the email&apos;s first words instead.</li>
      </ul>

      <H3>Writing with Pepper</H3>
      <P>
        Pepper can write an email&apos;s words for you. You say what you want; Pepper writes it into
        the email; you check it in the preview and save it, or put your own words back.
      </P>
      <ul className="list-disc ml-5 space-y-1.5 text-sm text-muted-foreground mb-4">
        <li>
          <strong>Write with Pepper</strong>, in the bar at the top (<strong>Pepper</strong> on a smaller screen), writes the whole email:
          the subject, the inbox line and the words in every heading, text, button and footer. Ask
          for less and Pepper changes less: &quot;only the subject&quot; or &quot;make the heading
          shorter&quot; leaves the rest as it is.
        </li>
        <li>
          <strong>Write this with Pepper</strong>, under the words of a text or footer block (tap the
          block to open it), writes that block alone. Once Pepper has written it, the button
          reads <strong>Write it again with Pepper</strong>.
        </li>
        <li>
          Say what you want in the box, up to 500 characters, for example &quot;a warm welcome for
          our new Sunday brunch; mention parking at the back&quot;. The quick
          words <strong>Friendlier</strong>, <strong>Shorter</strong>, <strong>More formal</strong>{' '}
          and <strong>Fix the spelling</strong> add their sentence to the box, on their own or after
          your words. Then press <strong>Write it</strong>.
        </li>
        <li>
          While Pepper writes, the email can&apos;t be changed and Save is off. <strong>Stop
          waiting</strong> (under the bar for the whole email, beside Write it for a block) gives it
          back to you: Pepper&apos;s answer is then not put in, but it still counts towards the AI
          allowance.
        </li>
        <li>
          Pepper&apos;s words go into the email as changes not saved yet, and the preview shows them
          at once. A line under the bar says what Pepper wrote, with a note for anything it kept as it
          was and why (on a phone the notes are behind <strong>Show notes</strong>).
        </li>
        <li>
          <strong>Undo Pepper&apos;s words</strong> (<strong>Undo</strong> on a phone) puts your words back. It works until you save,
          open another email or venue, Pepper writes new words again or you close the line with
          its X (while Pepper writes again the line stays, greyed out). If you
          changed Pepper&apos;s words afterwards, Undo takes those changes out too (the line says
          so). Only <strong>Save changes</strong> saves.
        </li>
      </ul>
      <P>
        Pepper writes words, nothing else. It never changes pictures or their words, links (a
        button&apos;s, a picture&apos;s or the addresses on your words), the Details, the look round
        every email, or the blocks themselves: it adds, removes and moves none. It writes in the
        language your words are in.
      </P>
      <P>
        Whatever Pepper writes, each box it changes is checked before you see it, and a box that
        fails keeps your words, with a note that says why:
      </P>
      <ul className="list-disc ml-5 space-y-1.5 text-sm text-muted-foreground mb-4">
        <li>
          Every field and link the email had is still in it, so a guest still gets the booking time,
          the manage link or the link to your menu. Pepper may move a field to another box, never
          drop it. The inbox line doesn&apos;t count here: the opened email doesn&apos;t show it, so
          a field Pepper moves only into the inbox line goes back where it was.
        </li>
        <li>
          A field that can be empty (a guest&apos;s notes, a refund line) keeps a line of its own:
          when it is empty its whole line is left out, and your other words must not go with it.
          Where you put words beside one yourself (&quot;Hi {'{guest_name}'},&quot;), Pepper may
          reword that line, a word or two longer at most, but not move more of your words onto it.
        </li>
        <li>
          Pepper never adds an address, phone number or amount (a price, a refund, a % off) that
          isn&apos;t in the email or in what you asked for. It is told not to make up offers or
          policies, so read its words in the preview before you save.
        </li>
        <li>
          No box is left empty, and none is longer than it may be. Underlining is not kept on the
          words Pepper writes: put it back with the U button if you want it.
        </li>
      </ul>
      <P>
        One thing changes without keeping your words: a field that isn&apos;t one of the
        email&apos;s own, or a link field such as <Mono>{'{manage_link}'}</Mono> written as words
        rather than as a link on words, is left out of Pepper&apos;s words, with a note.
      </P>
      <P>
        There is no Pepper button when Pepper is switched off or not set up for your group (Pepper
        &gt; Settings), when your role has no Pepper access or only View on Guest emails, at a
        venue that sends the group&apos;s or the standard words (give it its own first), and on the look. Each time you press Write it counts towards your
        group&apos;s AI allowance and your own daily share of it; in Reports, Pepper&apos;s model
        requests lists it under What for as Writing a guest email&apos;s words.
      </P>

      <H3>The look round every email</H3>
      <ul className="list-disc ml-5 space-y-1.5 text-sm text-muted-foreground mb-4">
        <li>
          <strong>The look</strong>, at the end of the list of emails, is what goes{' '}
          <strong>At the top</strong> and <strong>At the foot</strong> of every guest email: one look for the group.
          Each is a list of up to 12 blocks, any block but the Details: a logo, a logo beside a line of text in a
          two-column section, a footer, a divider.
        </li>
        <li>
          The standard look: your logo, centred, at the top; at the foot the venue&apos;s name and
          address (your brand name for an email that is the same at every venue), with your legal
          lines.
        </li>
        <li>
          <strong>Fonts</strong>: Arial, or your brand&apos;s fonts, which Apple Mail, iPhones and a few others
          show. The rest show Arial in their place.
        </li>
        <li>
          The look&apos;s colours follow each venue&apos;s Brand &amp; theme. <strong>Shown in the colours of</strong>{' '}
          only changes what you see on the right: the look itself is the group&apos;s.
        </li>
        <li>Save changes saves the look; <strong>Go back to the standard look</strong> takes yours off every email, and asks first.</li>
      </ul>

      <H3>Seeing it as the guest does</H3>
      <ul className="list-disc ml-5 space-y-1.5 text-sm text-muted-foreground mb-4">
        <li>
          The email on the right is the email as it will be sent, drawn by the same code that sends it, from what
          is on the screen (saved or not) with example values. It follows your changes half a second
          after you stop typing.
        </li>
        <li>
          <strong>Computer</strong> (600 px wide) or <strong>Phone</strong> (375 px);{' '}
          <strong>Dark</strong> shows it in dark mode as Apple Mail draws it (Gmail and Outlook apps
          may darken it their own way); <strong>Words only</strong> shows the plain copy sent for mail apps
          that don&apos;t show pictures or colours.
        </li>
        <li>
          Above it, how it shows in the inbox (its subject and inbox line). Under it, its size: Gmail cuts an
          email short at 102 KB.
        </li>
        <li>Its links don&apos;t open here, so it never leaves the page: send yourself a test to try them.</li>
      </ul>

      <H3>Sending a test</H3>
      <P>
        <strong>Send a test</strong> opens a window with your own email address filled in;{' '}
        <strong>Send the test</strong> sends what is on the screen, saved or not, with a made-up guest,
        through the venue&apos;s email settings (for Every venue, or an email that is the same at
        every venue, the settings of the venue that sends for the group). The subject starts
        with <strong>[TEST]</strong>, and it is listed in Last 50 sent. Up to 20 tests an hour for the
        group, tests sent at the same moment included. On the look, the test is the look round the
        first email. If it can&apos;t be sent, the window says why in the words Emails sent uses.
      </P>

      <H3>Saving and going back</H3>
      <ul className="list-disc ml-5 space-y-1.5 text-sm text-muted-foreground mb-4">
        <li><strong>Save changes</strong> saves the email&apos;s blocks, subject and inbox line together. It is off while there is nothing to save or a problem to put right.</li>
        <li>
          <strong>Go back to the standard words</strong> (or <strong>to your group&apos;s words</strong>, for a venue),
          under Whose words, asks first, then deletes the words you saved. Before a venue&apos;s own words are saved it
          is <strong>Drop them</strong>: nothing saved is deleted, and the venue goes on sending what it did.
        </li>
      </ul>

      <H3>Who can design emails</H3>
      <P>
        The <strong>Guest emails</strong> permission (the Roles and access page) covers every guest
        email. <strong>View</strong> opens the page, every email as guests get it and what was sent, marked
        View only; nothing can be changed. <strong>Manage</strong> changes the emails, a venue&apos;s own
        words and the look, sends tests and changes Settings, and adds pictures to the
        Media library for the Picture and Logo blocks; with Pepper access as well, it has Pepper
        write the words (Writing with Pepper). Online ordering, Gift vouchers or Loyalty
        permission gives nothing here.
      </P>

      <H3>The service that sends them</H3>
      <P>
        Most venues leave this as it is: Macaroonie&apos;s own account sends their emails. A venue with an
        email account of its own sets it in <strong>Settings</strong>, behind{' '}
        <strong>Email service and inbox logo</strong>.
      </P>
      <DataTable
        head={['Sent through', 'What it needs']}
        rows={[
          ['SendGrid', 'Nothing: with no key of its own, a venue\'s emails go out from Macaroonie\'s account. Add its own key to send from its own.'],
          ['Postmark', 'The Server token, from Postmark > Servers > your server > API Tokens. Good at getting booking emails into the inbox.'],
          ['Mailgun', 'A key and a Mailgun domain (e.g. mg.yourdomain.com) for each venue, and where the account is: one made in Europe only works with Europe chosen.'],
          ['Amazon SES', 'An access key, its secret and a region. The cheapest for a lot of emails. Amazon asks you to apply before the first one (about a day).'],
          ['Your own mail server', 'Any mail account: its server name, port, user name and password. Secure connection is on for port 465 and off for port 587.'],
        ]}
      />
      <P>
        Until a service has what it needs, nothing goes out from that venue: the page says so in red, here and on the list.
      </P>

      <H3>Who they come from</H3>
      <P>
        In Settings: the <strong>Name guests see</strong> (e.g. &quot;Wingstop Covent Garden&quot;), the{' '}
        <strong>Address they come from</strong> (one your email service has approved), and where{' '}
        <strong>Replies go to</strong>.
      </P>
      <InfoBox type="warn">
        If your email service hasn&apos;t approved the address, emails may be refused
        or land in spam. Its own help says how to approve a domain.
      </InfoBox>

      <H3>Reminders</H3>
      <P>
        Reminders go by themselves before each booking. In Settings, for each venue:
      </P>
      <ul className="list-disc ml-5 space-y-1.5 text-sm text-muted-foreground mb-4">
        <li><strong>Remind guests before their booking</strong>, on or off. Where it is off, the list says Not sent at that venue.</li>
        <li><strong>Send it 24 hours before</strong>: from 1 to 72 hours. 24 is the day before.</li>
        <li>Each booking gets at most one reminder for each start time (tracked by <Mono>reminder_sent_at</Mono>).</li>
        <li>When the booking moves (staff change the time or day, or the guest does on the manage page), the reminder moves with it. One already sent goes again before the new time; one whose moment has already passed for the new time is not sent, since the change itself is the latest news.</li>
        <li>A booking made after its time has begun (staff can book a time that has started) gets no reminder.</li>
        <li>A booking made, or moved, inside the reminder time (booked at 18:00 for 20:00 with reminders 24 hours before) gets no reminder: the confirmation or the change email has just gone. Moved later, past that time, it is reminded as usual.</li>
        <li>The reminder goes to the booking&apos;s email at the time it is sent: if staff change the email, the new one gets it; if they take it off, none is sent.</li>
        <li>If a booking is cancelled (or marked no-show) before the reminder fires, no reminder is sent. Only the cancellation email goes. If it is set back to confirmed before then, the reminder still goes.</li>
      </ul>

      <H3>What guests can do from their booking email</H3>
      <P>From the link in it, on their booking&apos;s own page. In Settings, for each venue:</P>
      <DataTable
        head={['Setting', 'To begin with', 'What it does']}
        rows={[
          ['Change their booking', 'On', 'Guests can change the day, the time or how many they are.'],
          ['Cancel their booking', 'On', 'Guests can cancel it.'],
          ['They can cancel up to 2 hours before', '2', 'After that they have to ring you. 0 lets them cancel right up to the booking.'],
        ]}
      />

      <H3>Last 50 sent</H3>
      <P>
        The newest 50 emails: what each was, who to, when, and how it went. Test emails are there too, marked a test.
        The words are the same on <strong>Emails sent</strong>:
      </P>
      <DataTable
        head={['It says', 'Meaning']}
        rows={[
          ['Sent',     'Handed to the email service, which delivers it.'],
          ['Waiting',  'About to go.'],
          ['Failed',   'It didn\'t go, with why under it. It is tried again by itself.'],
          ['Bounced',  'The guest\'s mailbox sent it back: a wrong address, or a full mailbox.'],
          ['Not sent', 'No longer needed, and why: a confirmation or change email for a booking that had started, or whose guest had arrived or was seated, when it was due (Not sent: guest is seated).'],
        ]}
      />

      <H3>Common issues</H3>
      <div className="space-y-2.5">
        <div className="space-y-1.5 border rounded-xl px-4 py-3">
          <p className="text-sm font-semibold">Guests aren't receiving emails</p>
          <p className="text-sm text-muted-foreground">
            Look at <strong>Emails sent</strong>, in the menu: Didn&apos;t arrive says which failed and why.
            Usually the email service didn&apos;t accept its key, it hasn&apos;t approved the address your emails
            come from, or the guest&apos;s address is misspelt. A booking with no email (a walk-in, or one booked without one) gets no
            emails at all; its booking shows <strong>No email</strong>.
          </p>
        </div>
        <div className="space-y-1.5 border rounded-xl px-4 py-3">
          <p className="text-sm font-semibold">Save changes is greyed out</p>
          <p className="text-sm text-muted-foreground">
            Either nothing has changed since the last save, or the email has a problem: it is shown
            in red under the subject or inbox line, or at the top of a block&apos;s settings (its row
            is marked), and above the email. A field name with a typo is the usual one: pick the
            field from the Field picker instead of typing it.
          </p>
        </div>
        <div className="space-y-1.5 border rounded-xl px-4 py-3">
          <p className="text-sm font-semibold">The email looks different in my mail app</p>
          <p className="text-sm text-muted-foreground">
            Mail apps draw emails their own way, dark mode most of all: Gmail and Outlook darken
            an email by their own rules, Apple Mail as Dark shows. Send yourself a test
            and look at it in the apps your guests use. Gmail with a non-Google account puts two
            columns one above the other at every width.
          </p>
        </div>
        <div className="space-y-1.5 border rounded-xl px-4 py-3">
          <p className="text-sm font-semibold">Reminder didn't send</p>
          <p className="text-sm text-muted-foreground">
            Check that <strong>Remind guests before their booking</strong> is on in Settings for this venue: where it
            is off, the list of emails says so. A booking made or moved closer than that many hours before gets no
            reminder at all, and one further off hasn&apos;t had its turn yet.
          </p>
        </div>
        <div className="space-y-1.5 border rounded-xl px-4 py-3">
          <p className="text-sm font-semibold">Guest can't modify or cancel from the email link</p>
          <p className="text-sm text-muted-foreground">
            In Settings, look under <strong>What guests can do from their booking email</strong>. With one of them
            off, its button isn&apos;t on the guest&apos;s page. Check how long before they can still cancel, and that
            the email still has its manage link: a button or a link to the manage link field.
          </p>
        </div>
        <div className="space-y-1.5 border rounded-xl px-4 py-3">
          <p className="text-sm font-semibold">Emails going to spam</p>
          <p className="text-sm text-muted-foreground">
            Make sure your sending domain has SPF, DKIM, and DMARC records configured with
            your email service. Send from an address of your own (not a free Gmail or Yahoo one).
            Your email service&apos;s own help says how.
          </p>
        </div>
        <div className="space-y-1.5 border rounded-xl px-4 py-3">
          <p className="text-sm font-semibold">Logo next to the sender in Gmail / Apple Mail</p>
          <p className="text-sm text-muted-foreground">
            Inbox avatars use <strong>BIMI</strong>, not an image inside the email.
            In Emails, Settings, open <strong>Email service and inbox logo</strong> and choose a square SVG
            (plain background). Then add the TXT record it shows at the DNS host for the domain your emails
            come from. You also need DMARC at <Mono>p=quarantine</Mono> or <Mono>p=reject</Mono>.
            Gmail and Apple Mail additionally require a Verified Mark Certificate (VMC)
            from DigiCert or Entrust. Yahoo and Fastmail show the logo without a VMC.
          </p>
        </div>
      </div>
    </section>
  )
}
