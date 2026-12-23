// src/pages/help/pepper-decks.jsx
// The Help page's "Slide decks and handouts from Pepper" section. Help.jsx gathers every
// file in this folder (except parts.jsx) and shows them by order, then id.
import { H2, H3, P, Mono, InfoBox, DataTable } from './parts.jsx'

export const id = 'pepper-decks'
export const label = 'Slide decks and handouts from Pepper'
export const order = 362

// ── SLIDE DECKS AND HANDOUTS FROM PEPPER ────────
export function Section() {
  return (
    <section id="pepper-decks" data-help="">
      <H2>Slide decks and handouts from Pepper</H2>
      <P>
        In its own chat (Ask Pepper, the Pepper page, and Pepper in the phone app) Pepper can
        make a short slide deck for a meeting, or a one-page handout to print, from the figures
        it looks up for you. The slides are drawn in your group&apos;s colours with your logo, and
        you can show them full screen or download them as a file.
      </P>

      <H3>Asking for a deck or a handout</H3>
      <P>
        Say what it is for and what should be in it, for example{' '}
        <em>&quot;Make a short deck for Monday&apos;s managers meeting: last week&apos;s sales by
        venue, the top five dishes and what to push this week&quot;</em>, or{' '}
        <em>&quot;A one-page handout on the closing checklist, to print&quot;</em>. Pepper looks
        the figures up first, as it does for any question; while it writes the slides the line
        under the chat says <strong>Writing the slides...</strong>. It puts on a slide only
        figures it looked up in the chat or that you gave it, and says what period they cover.
        Check them against the report or page before you present them.
      </P>
      <P>
        A slide can be a title, a few points, up to four big figures, a chart, a table, a
        diagram, numbered steps or a checklist. A deck has up to 16 slides, and each slide is
        kept short: at most 5 points, or a table of 6 rows and 4 columns. When there is more to
        say, Pepper splits it over two slides or makes a handout, which takes longer lists and
        tables on one page.
      </P>
      <P>
        A big figure always stays on one line, so Pepper keeps them short
        (<Mono>12.4k</Mono> rather than <Mono>12,431.50</Mono>) and the type gets smaller for a
        long one. A diagram on a slide is kept to what can be read: about 4 boxes going down,
        or 5 side by side going across; a bigger one goes on a handout. Charts and diagrams are
        easiest to read full screen or on a computer or tablet: on a phone the slide is small.
      </P>

      <H3>The deck in the chat</H3>
      <P>
        The deck comes as a card with its title, a line such as{' '}
        <Mono>Slide deck · 6 slides · version 1</Mono>, the first slide, and{' '}
        <strong>Previous</strong> and <strong>Next</strong> with the slide you are on between
        them. Nothing on a slide can be tapped: move with the buttons. A handout shows as one
        page that scrolls inside the card. Under the card Pepper says in a line what it shows
        and asks whether anything should change.
      </P>
      <DataTable
        head={['On the card', 'What it does']}
        rows={[
          ['Previous / Next', 'Moves through the slides. On a narrow card they are arrows.'],
          ['Open full screen (the arrows in the corner)', 'Shows the deck over the whole screen, at the slide you were on.'],
          ['Download .html', 'Saves the deck as a file you can open in any browser (below).'],
        ]}
      />

      <H3>Showing a deck full screen</H3>
      <P>
        <strong>Open full screen</strong> fills the screen with the slide as large as it fits,
        the title and <strong>Close</strong> at the top, and the slide buttons and Download
        under it. On a computer the arrow keys, Page Up and Page Down move between slides,
        Home goes to the first and End to the last; while the deck is full screen these keys
        move the slides only, never anything on the page behind it. Escape closes it; where
        the browser went full screen, the first Escape leaves the browser&apos;s full screen and
        the second closes the deck. When you close it, the card stays at the slide you got to,
        and it stays open while Pepper finishes writing its reply.
      </P>
      <P>
        On a phone or tablet held upright the slide sits at the top. Where turning the screen
        gives a bigger slide, a line under it says{' '}
        <strong>Turn your phone sideways for a bigger slide.</strong> (or tablet). An
        iPhone&apos;s browser keeps its bars when sideways, so it doesn&apos;t say that there. The
        Macaroonie Office app stays upright, so on a phone it turns the slide on its side to
        fill the screen and says{' '}
        <strong>The slide is on its side to fill the screen: turn your phone to read it.</strong>{' '}
        The buttons under it work as usual.
      </P>

      <H3>Changing a deck: versions</H3>
      <P>
        Ask for the change in the chat, for example{' '}
        <em>&quot;Make slide 3 a bar chart and drop slide 5&quot;</em>. Pepper makes the next
        version as a new card (<Mono>Slide deck · 5 slides · version 2</Mono>); slides you
        didn&apos;t ask to change are kept exactly as they were. The earlier card stays in the
        chat as it was, and each card shows and downloads its own version. A deck keeps up to 10
        versions; after that Pepper asks for a new deck with a new title.
      </P>

      <H3>Downloading and printing a deck</H3>
      <P>
        <strong>Download .html</strong> saves the deck as a file named after its title, for
        example <Mono>week-50-sales-and-what-to-push.html</Mono> (<Mono>-v2</Mono> on the end
        for version 2). Any browser opens it, with the slides one under another. To print it,
        open the file and print from the browser: each slide prints on its own page, and a
        handout prints on A4, with your colours even when the browser&apos;s background graphics
        setting is off. The file runs nothing and fetches nothing from the internet, so you can
        email it or put it on a shared drive. If the download fails, the card says{' '}
        <strong>The deck couldn&apos;t be downloaded. Check the connection and try again.</strong>
      </P>
      <InfoBox type="info">
        In the Macaroonie Office app on a phone, <strong>Download .html</strong> opens the
        phone&apos;s share menu: save the file to the phone or Drive, or send it. A table&apos;s or
        chart&apos;s downloads and a chat&apos;s export work the same way. On a copy of the app
        installed before 23 Dec 2026 the card says{' '}
        <strong>To download this deck, update the Macaroonie Office app, or open Macaroonie in your
        browser.</strong> Full screen works there, with the slide on its side (above).
      </InfoBox>

      <H3>Your colours, logo and fonts on the slides</H3>
      <P>
        The slides take the colours and logo from <strong>Brand &amp; theme</strong>, and your
        brand name in each slide&apos;s footer. A deck is drawn with them each time it is opened,
        so a change there shows on your decks the next time they load. The brand font shows
        only on a computer or phone that has it installed; elsewhere the slides use the
        device&apos;s own font. A logo that can&apos;t be read is left
        out and the brand name shows alone.
      </P>

      <H3>Who sees a deck and how long it is kept</H3>
      <P>
        A deck belongs to the chat it was made in: only you see it, as with the rest of your
        chats (managers don&apos;t see other people&apos;s decks). It is kept as long as the chat,
        which is set by <strong>Keep chats for</strong> on the Pepper page&apos;s Settings tab (90
        days to start), and it goes when the chat is deleted. Open the chat again from{' '}
        <strong>Earlier chats</strong> to find it. A card whose chat has gone says{' '}
        <strong>This deck is no longer kept.</strong> (a handout&apos;s card says handout). A card
        that can&apos;t load says{' '}
        <strong>The deck couldn&apos;t be loaded. Check the connection and try again.</strong>{' '}
        with a <strong>Try again</strong> button.
      </P>
      <P>
        One chat holds a few decks and their versions. Every deck Pepper writes counts, also
        ones it had to write again (a slide too long, say), since the chat carries them all.
        When it is full, Pepper says so: start a new chat for the next deck (the decks in the
        full chat stay).
      </P>

      <H3>Why a deck is shown in a closed frame</H3>
      <P>
        Macaroonie writes every slide itself from fixed layouts; Pepper only supplies the words
        and figures. The deck is shown in a closed frame that can&apos;t reach your sign-in, the
        rest of the app or the internet, and has no links. If a deck ever tried to open
        something else, the card replaces it with{' '}
        <strong>This deck tried to open something else, so it was stopped.</strong> Ask Pepper
        to make it again, and tell us if it happens. A card keeps the deck it first showed until
        the chat is opened again, so a change to your colours or logo can&apos;t set this off.
      </P>
    </section>
  )
}
