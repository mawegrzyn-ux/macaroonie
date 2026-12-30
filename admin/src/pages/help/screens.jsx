// src/pages/help/screens.jsx
// The Help page's "Digital signage" section. Help.jsx gathers every file in this
// folder (except parts.jsx) and shows them by order, then id.
import { H2, H3, P, InfoBox, DataTable } from './parts.jsx'

export const id = 'screens'
export const label = 'Digital signage'
export const order = 330

// ── DIGITAL SIGNAGE ────────────────────────────────
export function Section() {
  return (
    <section id="screens" data-help="">
      <H2>Digital signage</H2>
      <P>
        Screens on your walls that show what you choose: your menu, an offer, an event, opening times, a job,
        a notice for staff, or the orders that are ready. They can hang over the counter, in the window, in the dining room
        or in the staff room. There are four pages under Store tech in the menu: <strong>Digital signage</strong> (the
        screens themselves), <strong>Signage boards</strong> (what you design for them),{' '}
        <strong>Signage playlists</strong> (things that take turns) and <strong>Signage walls</strong>{' '}
        (several screens showing one picture). The tabs at the top of each go to the other
        three. Prices come from your <strong>published</strong>{' '}
        menus, so a price change appears on every screen when you publish the menu (now or at the
        time you scheduled). Dishes marked sold out (on the till or the Online orders board) show
        as sold out within seconds.
      </P>
      <DataTable
        head={['To', 'Do this']}
        rows={[
          ['Put a poster or a video on a screen', 'Its Settings, What it shows, A picture or video. No board to design.'],
          ['Tell everyone something now', 'Show a message, on Digital signage.'],
          ['Change every screen in the window', 'Show on several, on Digital signage.'],
          ['Make a board for an offer, an event or a job', 'New board, on Signage boards, and pick what it is for.'],
          ['Show things at certain times', 'A playlist, with times on its lines.'],
        ]}
      />

      <H3>What you need</H3>
      <P>
        Any screen that can run Chrome: an Android TV box or stick, a smart TV with Chrome, an
        Android tablet, or a PC. Fully Kiosk Browser (Android) works too. The screen needs the
        internet to get started and for changes; if the internet drops, it keeps showing its
        boards, photos, videos and fonts, and catches up as soon as it is back online.
      </P>

      <H3>Adding a screen</H3>
      <ol className="list-decimal ml-5 space-y-2 text-sm text-muted-foreground mb-4">
        <li>In the admin, open <strong>Digital signage</strong>, pick the venue at the top of the page and press <strong>Add a screen</strong>. It shows the address to open (screens.your-domain).</li>
        <li>Open that address on the screen, in Chrome. In Chrome&apos;s menu choose <strong>Install app</strong> (or <strong>Add to Home screen</strong>): it then opens full screen with no address bar. In Fully Kiosk, set the address as the Start URL.</li>
        <li>The screen shows a six-letter code and a QR code (both change every 15 minutes until they&apos;re used).</li>
        <li>Type the code in the Add a screen window and press <strong>Next: name it</strong>. Give the screen a name that says where it hangs (e.g. Counter left), say the place, and pick what it shows. Or scan the QR code with your phone: it opens the installer app (see Installer app) to do the same there. The screen shows it within a few seconds.</li>
      </ol>
      <H3>Adding a screen before you have it</H3>
      <P>
        In <strong>Add a screen</strong>, tap <strong>Link it later</strong>. Give it a name, what it shows and
        its size, then <strong>Add the screen</strong>. <strong>Add another</strong> does the next one. Each is listed
        as <strong>Not linked</strong>: you can change its settings and give it a place in a wall while it waits.
      </P>
      <P>
        When the screen is up, open the address on it, tap <strong>Link a device</strong> on its row and type the code
        it shows. With the installer on your phone, scan the code and choose <strong>One already here</strong>. It
        keeps its name, what it shows, its size and its place in a wall.
      </P>
      <P>
        Each screen is a row: a small picture of what it shows (for a screen in a wall, its part of the wall&apos;s board), whether it is working (or when it was
        last seen), and which board or playlist it shows. A blue label with the wall&apos;s name says it is part
        of a wall, and where. Drag the rows into the order you like.{' '}
        <strong>Which one is it?</strong> shows its name on the screen for 20 seconds, so you can tell which
        is which. <strong>Settings</strong> changes what it shows, its name and size, and <strong>How it
        hangs</strong>: turn the board for a screen hung on its side (for TVs that can&apos;t turn it
        themselves).
      </P>
      <P>
        At the foot of its settings, <strong>Load it again</strong> restarts the board on a screen that
        looks stuck, <strong>Replace the device</strong> moves the screen to a new box or TV by its code (the
        old one stops), and <strong>Take it off</strong> asks first, then sends it back to showing a code: its
        name and settings go, and its place in a wall is left empty.
      </P>
      <P>
        On the screen itself, five quick taps (or five presses of OK on a TV remote) open its own
        settings: its name and its short name (S1, S2 ...), the venue, what it is showing, whether it is online, Reload, and{' '}
        <strong>Disconnect this screen</strong> (asked twice). A disconnected screen shows a new code and
        is listed here as <strong>Not linked</strong>, with its name and boards kept: <strong>Link a
        device</strong> on its row links it again.
      </P>
      <P>
        A screen that ever starts with nothing on it (black, no code and no board: a part of the screen
        program couldn&apos;t be loaded) tries again by itself every minute until it starts. While it is
        like that it doesn&apos;t answer Load it again from this page and shows here as last seen a while ago; turning the
        screen off and on, or reloading it on the device, starts it at once.
      </P>
      <P>
        <strong>With several venues</strong>: boards and playlists are shared by every venue unless you say, as you make one,
        that it is only one venue&apos;s (see The group&apos;s and the venue&apos;s own). With one design for all, each screen shows its own venue&apos;s sold out dishes and order
        ready board. Screens and walls belong to a venue. Digital signage and Signage walls show those of
        the venue picked at the top of the page, and a new screen or wall is made there. A screen&apos;s
        settings can move it to another venue.
      </P>

      <H3>A picture or a video, with no board to design</H3>
      <P>
        Wherever you pick what a screen shows, choose <strong>A picture or video</strong>, then{' '}
        <strong>Pick a picture</strong> or <strong>Pick a video</strong>. It comes from Media, where you can add a new one too. It
        fills the screen. A picture of another shape loses its edges: use one of the screen&apos;s shape (16 to 9 for
        most TVs). A playlist takes them too, with <strong>Add a picture</strong> and <strong>Add a video</strong>; a
        video starts with its own length. They aren&apos;t listed on Signage boards. One that no screen or playlist shows any more is cleared away after a day, the
        next time someone picks one.
      </P>

      <H3>Where a screen hangs, and showing something on several</H3>
      <P>
        <strong>Where it hangs</strong>, in a screen&apos;s settings, is its place: Counter, Window, Dining room, Waiting
        area, Staff room, or your own word. The places you use are buttons above the list, to see only the screens there.
      </P>
      <P>
        <strong>Show on several</strong> puts one board, picture, video or playlist on all the screens of the venue, or on
        those in one place. Screens in a wall go on showing what the wall does.
      </P>

      <H3>A message on the screens now</H3>
      <P>
        <strong>Show a message</strong> puts a few words over whatever the screens show: along the bottom, or over the
        whole screen, and white on red when it is <strong>Urgent</strong>. Pick the places (none picked is every screen), and how long: 15
        minutes, an hour, the rest of today, or until it is taken off. With several venues it can go to all of them.
      </P>
      <P>
        While it is on, the page says how many screens have it and which haven&apos;t answered. <strong>Take it off</strong> ends
        it at once. With two messages on, a screen shows the newer one.
      </P>
      <InfoBox type="warn">
        A screen with no internet doesn&apos;t get a message, so don&apos;t count on it for a fire or an accident.
      </InfoBox>

      <H3>Who can do what</H3>
      <P>
        On Roles and access, Digital signage has three levels that open it. <strong>View</strong> looks. <strong>Use</strong> also
        shows messages, takes them off and changes which board, picture or playlist a screen shows. <strong>Manage</strong> also adds
        and sets up screens, and changes boards, playlists and walls.
      </P>

      <H3>Designing a board</H3>
      <P>
        <strong>Signage boards → New board</strong>: pick what it is for (a menu, an offer, an event, opening
        times, what guests say, a job, welcome, a staff notice, order numbers, a big picture, or empty). Each is shown in your
        brand&apos;s colours and fonts, with example words to type over. Give it a name and the screen&apos;s size (Full HD
        landscape or portrait, 4K, HD, or your own). The designer opens: the board fills the page, with one
        panel beside it. <strong>Add a part</strong> lists what a board can hold and your menus&apos; sections
        (tap Add, or drag it onto the board). Drag a part to move it (press anywhere on it, photos
        included), drag its corner to resize it; parts snap to a grid (hold Alt to place freely,
        arrow keys nudge). On a tablet, tap a part first, then drag it. Tap a part and the panel shows its
        settings; press <strong>Done</strong> to go back. <strong>Board settings</strong> has the board&apos;s
        name, size, background, colours, fonts and price style. What few boards need is folded away (Sizes
        and colours, Movement, Place and size, Snapping).
      </P>
      <P>
        <strong>Undo</strong> and <strong>Redo</strong> at the top step back and forward through what you
        changed since you opened the board (Ctrl Z and Ctrl Shift Z on a keyboard). Nothing is kept until{' '}
        <strong>Save changes</strong>; <strong>Discard changes</strong> goes back to the last save, and leaving
        with changes not saved asks first. If someone else saves the same board while you are changing it, yours
        stays on the screen and a note says so: Save changes puts yours in place of theirs, Discard changes shows
        you theirs. Playlists and walls do the same.
      </P>
      <P>
        <strong>Grid</strong>: the grid button above the board (next to the zoom buttons) shows lines
        over the board where parts snap, with every fifth line darker. Zoomed out, the lines
        are drawn every few snap steps so they don&apos;t run together. The snap step is in
        Board settings under Snapping. Your choice is remembered on this device.
      </P>
      <P>
        <strong>Colours</strong>: every colour shows your brand&apos;s colours first
        (the Brand &amp; theme page): tap one to use it. To use any other colour, tap the
        square below them for your device&apos;s colour picker, or type a code like
        #f5b301. A ticked swatch means that theme colour is in use; a ring round the square
        means a custom colour.
      </P>
      <P>
        <strong>Make a look</strong> (Board settings, Start from your brand): the background, colours and
        fonts from a picture and a few words. A light look gives the board a deep background with light words, which
        reads best from across the room. See Website Builder, Make a look from a picture.
      </P>
      <P>
        <strong>Photos and videos from your computer</strong>: drag them straight onto the board.
        Dropped on a picture (or video) part, they replace its picture; dropped anywhere else,
        they become a new part there, the photo&apos;s own shape. They go into Media too, and the
        same file dropped twice is only kept once.
      </P>
      <DataTable
        head={['Part', 'What it shows']}
        rows={[
          ['Menu list', 'A section of a menu (or dishes you pick), with prices, descriptions, options (Small £3 · Large £4), allergen tags and calories. 1 to 4 columns, sizes and colours, dotted line to the price. The menu sections listed under Add a part add one in a tap.'],
          ['Featured dish', 'One dish, large, with its photo from the menu, description and price.'],
          ['Price', 'Just a dish\'s price (or one option\'s), to put on a photo or a designed background, so the price still updates.'],
          ['Heading / Text', 'Your own words, any font and size.'],
          ['Image', 'A photo, logo or picture from Media.'],
          ['Video', 'A video from Media (MP4 or WebM, up to 150 MB), playing on a loop, sound off unless you tick With sound. Each screen keeps a copy, so it plays without the internet. Use MP4 (H.264): it plays on every screen.'],
          ['Scrolling text', 'A line of text moving across the board, like a news ticker. Set its speed, gap and direction.'],
          ['Box or line', 'A coloured panel behind other parts, or a line (make it thin).'],
          ['Clock', 'The venue\'s time, with the date if you like.'],
          ['QR code', 'A code guests scan with their phone: the website, online ordering, booking a table, writing a Google review, or an address you type (a job, a survey). Each screen leads to its own venue\'s. Try it with your phone from where guests stand.'],
          ['Opening times', 'The venue\'s own, the week or today only, with Open until 22:00 or Opens at 17:00. Closed days and special hours, such as Christmas, show with their date.'],
          ['Venue details', 'The venue\'s name, address, phone and website, so one board fits every venue.'],
          ['Review', 'Reviews you approved on Reviews, with at least the stars you pick, taking turns. A long one is written smaller.'],
          ['Offer', 'A promotion that is on now, by its name and words. It leaves the board when the offer ends. One only for online orders shows when you pick it, and says so. One with a code never shows.'],
          ['Allergen key', 'What the tags on this board\'s dishes mean, from your allergen notice.'],
          ['Store status', 'The venue\'s tills, kitchen screens, kiosks, printers, card machines, signage screens and venue hub as a honeycomb, the same as Store tech → Device status: each a hexagon coloured and marked by whether it is working, with what needs attention and a key under it. For staff screens only (see below).'],
        ]}
      />
      <H3>The Store status part: the kit on a back office screen</H3>
      <P>
        The <strong>Store status</strong> part shows the venue&apos;s kit as the Device status page&apos;s honeycomb, on
        a signage screen: one hexagon per till, kitchen screen, kiosk, printer, card machine, signage screen and
        the venue hub, grouped by kind, green when working, amber when it needs a look, red when down, grey
        when not linked or not checked yet, each with its mark (a tick, an exclamation mark, a cross, a dash)
        and the ring of its kind. The big hexagon first is the venue overall. Under it, <strong>Needs
        attention</strong> lists what is down or needs a look, worst first, with when it was last seen, and the
        key says what the rings, fills and the venue hub&apos;s inner ring mean. The screen shows its own
        venue&apos;s kit and checks about every 45 seconds (moved to another venue, it shows Checking the kit
        until that venue&apos;s answer comes). Something down glows on the screen, not in the designer.
      </P>
      <P>
        It says what Store tech → Device status says about the same venue, at the same moment: the same hexagons,
        the same words. A till that stops calling in turns <strong>Offline</strong> on the screen when it does
        on the Device status page (five minutes after it was last heard from), even between the screen&apos;s checks,
        and a printer whose venue hub goes down says <strong>Hub down</strong> on both. If the screen
        can&apos;t check (the venue&apos;s internet is down), it keeps judging what it last had by the clock, so
        kit still turns Offline, and after two missed checks it says <strong>Not updated since</strong> and
        the time of its last answer.
      </P>
      <P>
        <strong>In the previews</strong> (the board pictures on Signage boards, a playlist&apos;s and a
        wall&apos;s preview, the designer) the part shows a venue&apos;s real kit, as its screens do: a
        wall&apos;s own venue; for a playlist, the venue whose screens show it (with an <strong>As at</strong>{' '}
        pick when screens at several venues show it); in the designer, the venue picked in{' '}
        <strong>As at</strong> (above the board; it starts on your only
        venue, or on the one whose screens show the board); on Signage boards, the venue picked at the
        top of Digital signage. Where there is no venue to show (or its kit couldn&apos;t be read just then), or
        the part shows the tills and other kit and your role can&apos;t see them, it shows{' '}
        <strong>example kit</strong> (Counter 1, Drive thru...) with a yellow <strong>Example kit</strong> tag
        and a large EXAMPLE across it, so it never passes for the real thing; a part that shows only the signage
        screens shows the venue&apos;s real ones. The words under a preview, and the part&apos;s settings in the
        designer, say which it is. The Order status part&apos;s example numbers are marked the same way, the
        tag above the Preparing and Ready titles. A screen never shows either.
      </P>
      <P>
        In the part&apos;s settings: <strong>What it shows</strong> (tap kinds to show only those; none picked
        shows all of it; with only some picked, the big hexagon is named for them, Tills and printers only, as
        it counts only those), names on the hexagons, the venue&apos;s health first, what needs attention and
        the key; and under <strong>Sizes and colours</strong>, <strong>Large</strong> or{' '}
        <strong>Compact</strong> hexagons (they always fit the part), the size of
        the words under it and the colour of the group names. The words take the board&apos;s fonts and text
        colour; on a dark board the part takes the dark look.
      </P>
      <InfoBox type="warn">
        The Store status part names the venue&apos;s kit (Drive thru till, Kitchen printer), so put it only on
        boards for staff screens: the back office, the kitchen, the manager&apos;s office. Don&apos;t put it on a
        board guests can see. A screen only gets the kit when one of its boards has the part, and it gets
        names and states only (no addresses or serial numbers).
      </InfoBox>
      <P>
        The tills, kitchen screens, kiosks, printers, card machines and venue hub show only when the part was
        placed (or the board last saved) by someone with Store tech access, who can see them on the Device status page.
        Placed by someone with Digital signage access only, the part shows the signage screens alone, and says so on
        the board itself (Tills and other kit hidden: someone with Store tech access must save this board) and in
        its settings; it shows the rest once someone with Store tech access saves the board. Changing a board
        doesn&apos;t take that away from a part already on it. When someone with Store tech access opens such
        a board, the designer draws the part as it will be once saved (all the kit), a yellow line under the
        top bar says its screens show the signage screens only until then, and <strong>Save changes</strong> is
        ready to press, with nothing else to change.
      </P>
      <P>
        The designer shows the prices guests see now. <strong>Prices not live yet</strong>, above the board,
        shows the menus as saved but not yet published, and <strong>As at</strong> beside it shows a
        venue&apos;s sold out dishes and its
        kit in Store status parts, so you can check how the board will look there. A menu that has never been published
        shows nothing on a board until you publish it. Sections set to <strong>Hide
        everywhere</strong> never show.
      </P>
      <P>
        Sold out dishes are crossed out with <strong>Sold out</strong> (wording in Board
        settings, Prices and sold out), or left out if you pick <strong>Leave out</strong> on the part.
      </P>
      <P>
        <strong>Combos on a board.</strong> A Menu list or Featured dish part has{' '}
        <strong>Combos</strong>: <strong>Like the menu</strong> shows a combo as its name,
        description and price (&ldquo;from £11.00&rdquo; when choices can cost more);{' '}
        <strong>How to order (steps)</strong> also shows its steps numbered 1, 2, 3, each with
        its rule (Choose 1, Optional, up to 2), its choices and their extra charges, and
        &ldquo;With Fries&rdquo; on a step that only shows with an earlier pick, like a
        how-to-order poster.
      </P>

      <H3>Animation</H3>
      <P>
        Under <strong>Movement</strong>, any part can <strong>come on</strong> with a movement (fade, rise up,
        drop down, from the left or right, zoom, pop, wipe), taking the time you set and starting after a delay, so
        parts can arrive one after another. A part can also keep moving <strong>while on</strong>{' '}
        (pulse, float, swing, slow zoom, blink). Press <strong>Play</strong> at the top of the
        designer to watch the board as the screens will show it (videos play and scrolling text
        moves too); press Stop to place parts where they end up. In Board settings, Movement,{' '}
        <strong>Move the parts on again every</strong> replays the entrances, for a board that
        stays on for a long time.
      </P>

      <H3>Writing a board&apos;s words with Pepper</H3>
      <P>
        Pepper can write the words on a board for you: headings, text, scrolling text, the
        title over a menu list and the two column titles of an Order status part. You say what you
        want; Pepper writes it onto the board; you check it on the board and save it, or put your
        own words back.
      </P>
      <ul className="list-disc ml-5 space-y-1.5 text-sm text-muted-foreground mb-4">
        <li>
          <strong>Write the words with Pepper</strong>, in the panel beside the board while no part is
          picked, opens a row under the top bar for the whole board. Ask for less and Pepper changes less: &quot;only the
          scrolling text&quot; or &quot;shorter headings&quot; leaves the rest as it is.
        </li>
        <li>
          <strong>Write this with Pepper</strong>, under a part&apos;s words (tap the part to open
          it), writes that part alone. Once Pepper has written it, the button reads{' '}
          <strong>Write it again with Pepper</strong>.
        </li>
        <li>
          Say what you want in the box, up to 500 characters, for example &quot;a scrolling line for
          our lunch deal, two courses for £12&quot;. The quick words <strong>Friendlier</strong>,{' '}
          <strong>Shorter</strong>, <strong>More formal</strong> and <strong>Fix the
          spelling</strong> add their sentence to the box. Then press <strong>Write it</strong>.
        </li>
        <li>
          An empty box stays empty unless it is the only box in the part you ask for, or you tick{' '}
          <strong>Also fill empty boxes</strong>. A menu list with no title of its own shows its
          section&apos;s name, and an Order status column with no title shows Preparing or Ready:
          those count as empty too.
        </li>
        <li>
          While Pepper writes, the board can&apos;t be changed or saved. <strong>Stop
          waiting</strong> gives it back to you: Pepper&apos;s answer is then not put in, but it
          still counts towards the AI allowance.
        </li>
        <li>
          Pepper&apos;s words go onto the board as changes not saved yet. A line under the bar says
          what Pepper wrote and where saving shows it (&quot;Saving shows this on the screens at 2
          venues straight away&quot;), with a note for anything it kept as it was and why.
        </li>
        <li>
          <strong>Undo Pepper&apos;s words</strong> puts your words back. It works until you save,
          open another board, Pepper writes new words again or you close the line with its X. If you
          changed things after Pepper wrote, Undo takes those changes out too (the line says so).
          Only <strong>Save changes</strong> saves, and a saved board shows on its screens straight away.
        </li>
      </ul>
      <P>
        Pepper writes words, nothing else. It never changes the dishes, prices, descriptions or
        section names (they come from your menus), pictures, colours, fonts, sizes or places, and
        it adds, removes and moves no part. It reads the dish names of each menu list as the
        designer shows them (the menu guests see now, or the one not live yet), so its words can name them.
      </P>
      <P>
        Whatever Pepper writes, each box it changes is checked before you see it, and a box that
        fails keeps your words, with a note that says why: no box is left empty, none is longer than
        it may be, Pepper never adds a price, an amount, an address or a phone number that
        isn&apos;t already on the board, in a dish&apos;s name or in what you asked for, and never
        an allergen or diet word (vegan, gluten free and the like) that isn&apos;t already in that
        box or in what you asked for. Pepper only guesses how many words fit a part from its size
        and font, so look at the board before you save.
      </P>
      <P>
        The words have limits, the same when you type them: 500 characters for a heading,
        text or scrolling text, 120 for a menu list&apos;s title and 40 for a column title.
      </P>
      <P>
        There is no Pepper button when Pepper is switched off or not set up for your group (Pepper
        &gt; Settings), when your role has no Pepper access, or with only View on Digital signage. Each
        time you press Write it counts towards your group&apos;s AI allowance and your own daily
        share of it; in Reports, Pepper&apos;s model requests lists it under What for as Pepper in
        the signage screen designer.
      </P>

      <H3>Playlists and times of day</H3>
      <P>
        <strong>Signage playlists</strong>: a playlist is a list of boards, pictures and videos that take turns, each for the seconds you
        set (drag to reorder). Each playlist says in a sentence what it does (Breakfast from 07:00 until 11:00,
        then Lunch until 15:00). <strong>Set times and dates</strong> on a board to show it only
        then, for example a breakfast board 07:00 to 11:00 and a lunch board 11:00 to 15:00. A time
        ends just before its end time, so the lunch board takes over at exactly 11:00. Boards with
        no times show all the time. One from 22:00 to 02:00 goes on past midnight, and counts as the evening before. When nothing
        is on, the screen goes black, or shows what you pick under <strong>When nothing is on</strong>. Times are the
        venue&apos;s time. Save the playlist, then pick it for a screen.
      </P>
      <P>
        Each board <strong>comes on with</strong> a movement (cut, fade, slide in from either
        side, slide up or down, zoom, wipe) at the speed you pick. A board with a video offers{' '}
        <strong>As long as its video</strong> to show it for exactly that long.{' '}
        <strong>Play</strong>, on the picture under the list, shows the boards with their transitions (up to 5
        seconds each, so you can check quickly). Screens with the same playlist change boards at
        the same moment.
      </P>

      <H3>The group&apos;s and the venue&apos;s own</H3>
      <P>
        With several venues, a new board or playlist is <strong>Every venue&apos;s</strong> or only one venue&apos;s. A venue&apos;s own
        shows only there. Someone who has only some venues sees the group&apos;s, can put them on a screen and copy
        them, and changes only their venue&apos;s own.
      </P>
      <P>
        In a playlist every venue shares, <strong>Add the venue&apos;s own</strong> leaves room for each venue: its own
        playlists show there, those with <strong>Takes its turn in the group&apos;s playlists</strong> ticked, for the times
        set on them. A venue with none is skipped.
      </P>

      <H3>What the screens showed</H3>
      <P>
        Each screen counts how long it showed each thing each day, also while it has no internet, and says so
        every ten minutes. Its settings show the last seven days under <strong>What it showed</strong>. For all of them
        together, open the report What the screens showed. A screen can&apos;t tell whether the TV itself was switched on.
      </P>

      <H3>Turning the TVs off at night</H3>
      <P>
        Macaroonie can&apos;t switch a TV on or off. Most TVs have a timer in their own menu (look for Timer, or On/off time):
        set it there.
      </P>

      <H3>Your food hygiene rating on a screen</H3>
      <P>
        Get the picture of your rating from the Food Standards Agency&apos;s website and show it as a picture. Show only
        the rating you have now, so change it after each inspection: the screen doesn&apos;t know when it changes.
      </P>

      <H3>Walls: several screens, one picture</H3>
      <P>
        Screens side by side (or stacked) can show one board between them: one picture across all
        of them, changing boards, playing videos and scrolling text together.
      </P>
      <ol className="list-decimal ml-5 space-y-2 text-sm text-muted-foreground mb-4">
        <li>Add each screen as usual (the Digital signage page).</li>
        <li><strong>Signage walls → New wall</strong>: name it and pick how many screens across and down.</li>
        <li>Under <strong>Which screen goes where</strong>, pick each screen as you look at the wall (left, right, top left ...).</li>
        <li>Under <strong>Frames and venue</strong>, <strong>Hidden where two screens meet</strong> is how much of the picture hides behind the frames, so lines and text stay straight across (0 for frameless screens).</li>
        <li>Under <strong>What it shows</strong>, press <strong>Make a board</strong>: it is the wall&apos;s size (two Full HD screens side by side make 3840 x 1080, plus what is hidden). Save the wall, then <strong>Design it</strong>. The designer shows dashed lines where the screens meet, so nothing important sits on a join.</li>
        <li>Or pick a board (or a playlist of wall-sized boards) there and save the wall. The preview shows which part each screen gets.</li>
      </ol>
      <P>
        A screen on a wall shows the wall&apos;s board instead of its own; take it off the wall
        (pick No screen) to give it its own board again. The screens keep in step on their own
        (each sets its clock from Macaroonie), so they don&apos;t need to see each other.
      </P>


      <H3>Sold out from the till</H3>
      <P>
        On the till, <strong>hold a dish down</strong> (or tap one that&apos;s sold out) and choose{' '}
        <strong>Sold out for today</strong> (back on at midnight), <strong>Sold out until I put it
        back</strong>, or <strong>Back on sale</strong>. It changes the till, online ordering, the
        Online orders board and the screens at once. Till roles need <strong>Mark dishes sold
        out</strong> (Supervisor and Manager have it), or a manager types their PIN. It needs the
        till to be online. Tills and kiosks also check what is sold out every 30 seconds (or as set in Store tech, Device updates), so one
        that missed the change catches up within half a minute.
      </P>
      <InfoBox type="tip">
        Changing a board or playlist reaches the screens within seconds. If a screen seems stuck, open its
        settings and press <strong>Load it again</strong>, or check it&apos;s online.
      </InfoBox>
    </section>
  )
}
