// src/pages/docs/customer-displays.jsx
// The Docs page's "Customer displays" section. Docs.jsx gathers every file in this
// folder (except parts.jsx) and shows them by order, then id.
import { H2, H3, P, Mono, DataTable } from './parts.jsx'

export const id = 'customer-displays'
export const label = 'Customer displays'
export const order = 285

export function Section() {
  return (
    <section id="customer-displays" data-doc="">
      <H2>Customer displays</H2>
      <P>
        Migration 440, design document <Mono>docs/CUSTOMER_DISPLAY.md</Mono>. A display is a device of kind{' '}
        <Mono>display</Mono> (short codes D1, D2...), paired and signed in as tills and kiosks are. Its
        settings are <Mono>display_design_id</Mono> (none: the group&apos;s first design) and{' '}
        <Mono>source_id</Mono> (the till or kiosk it follows; none: on its own). It runs the{' '}
        <Mono>pos/</Mono> build at <Mono>customerdisplay.&lt;root&gt;</Mono>;{' '}
        <Mono>display.&lt;root&gt;</Mono> forwards there.
      </P>

      <H3>Where the rules are</H3>
      <DataTable
        head={['File', 'What']}
        rows={[
          ['shared/customerDisplay.js', 'The design (normaliseDisplay(), displayProblems()), sizes and proportions, templates, what a guest may see (displayView()), which page that is (pageOf()), signatures (cleanSignature(), signaturePath()), how long entries are kept (ENTRY_KEEP_DAYS).'],
          ['shared/customerDisplayHtml.js', 'What a zone looks like, zoneHtml(): the one drawing for the display and the designer. Everything typed is escaped there.'],
          ['api/src/services/displaySvc.js', 'The live order, asking, entries, erasing and the clean-up.'],
          ['pos/src/display/', 'The display app.'],
          ['pos/src/components/AskCustomer.jsx, pos/src/kiosk/guestDisplay.js, pos/src/lib/guestDisplay.js', 'What the till and the kiosk send.'],
          ['admin/src/components/layout/gridDrag.js', 'Dragging and resizing on a grid, shared with the till layout designer.'],
        ]}
      />

      <P>
        <strong>Brand.</strong> <Mono>displayFromKit()</Mono> (<Mono>shared/themeKit.js</Mono>) puts Brand &amp; theme&apos;s
        colours and fonts on a design: a new one (<Mono>brandedTemplate()</Mono>), the designer&apos;s Use the brand and
        Brand &amp; theme&apos;s Other designs. A design has <Mono>font</Mono> and <Mono>font_heading</Mono>. The
        group&apos;s own font files that it names come as <Mono>fonts</Mono> in <Mono>GET /pos-api/config</Mono>, and{' '}
        <Mono>useOwnFonts()</Mono> (<Mono>pos/src/lib/ownFonts.js</Mono>, the kiosk&apos;s too) writes their @font-face rules.
      </P>

      <H3>Tables</H3>
      <DataTable
        head={['Table', 'Holds']}
        rows={[
          ['display_designs', 'The group\'s designs: name and design (jsonb).'],
          ['display_now', 'One row for each till or kiosk with a display: the view its guest sees, its count n, and what staff asked for (ask).'],
          ['display_entries', 'What guests entered: kind receipt, newsletter, signature or answer, the check, the display and the value. Never an email address.'],
        ]}
      />

      <H3>Routes</H3>
      <DataTable
        head={['Route', 'Who', 'What']}
        rows={[
          ['GET, POST /api/customer-displays/designs', 'pos_setup view, manage', 'The designs and which displays show each; make one.'],
          ['GET, PUT, DELETE /api/customer-displays/designs/:id', 'pos_setup view, manage', 'One design. PUT replaces the whole design and pushes it to the displays. One picked for a display can\'t be deleted.'],
          ['GET /api/customer-displays/checks/:checkId/entries', 'pos_reports view', 'What a guest entered for a check.'],
          ['DELETE /api/customer-displays/entries/:id', 'pos_reports manage', 'Deletes one entry.'],
          ['POST /pos-api/display/show', 'a till or kiosk', 'What its guest sees now, with its count: an older count never goes over a newer.'],
          ['GET /pos-api/display/now', 'a display', 'The order of the device it follows, and what is asked.'],
          ['POST /pos-api/display/entries', 'a display', 'What the guest entered, only for the order its device shows now.'],
          ['GET, POST /pos-api/display/ask, POST /pos-api/display/ask/end', 'a till', 'Asks the guest, reads the answer, stops asking.'],
        ]}
      />
      <P>
        Adding, renaming, moving, replacing and removing a display go through the same device routes as the
        other kinds (<Mono>/api/pos/devices</Mono>). Its design comes with <Mono>GET /pos-api/config</Mono>.
      </P>

      <H3>How it stays live</H3>
      <P>
        The till sends a view whenever it changes. The server writes it to <Mono>display_now</Mono> and pushes{' '}
        <Mono>display.now</Mono> to the room <Mono>display:&lt;device id&gt;</Mono> of every display that
        follows it; <Mono>pos.display</Mono> tells the till that an answer came. A display also asks every few
        seconds, goes to Welcome when it has heard nothing for half a minute, and drops an order that
        hasn&apos;t been spoken of for 15 minutes (<Mono>VIEW_KEPT_MS</Mono>), a paid one after 4
        (<Mono>THANKS_KEPT_MS</Mono>).
      </P>

      <H3>Entries and personal data</H3>
      <P>
        An entry for an order becomes the event <Mono>check.guest_entry</Mono> through the sequencer. Its
        payload is the entry&apos;s id and kind, and a question&apos;s words: events are kept for good, so an
        email address or a signature never goes in one. Only the server makes it, as the display&apos;s own
        staff member (<Mono>displayStaff()</Mono>), which may send nothing else. An email for a receipt goes
        through <Mono>guestReceipt()</Mono> (<Mono>receiptSvc.js</Mono>), as a kiosk&apos;s does: sealed until the order is
        paid, a day at most. One for the newsletter becomes a customer with the source{' '}
        <Mono>customer_display</Mono>. The daily clean-up (<Mono>jobs/ai-cleanup.js</Mono>) deletes entries past their
        days, and anonymising a customer deletes theirs (<Mono>eraseEntriesOfCustomer()</Mono>).
      </P>
    </section>
  )
}
