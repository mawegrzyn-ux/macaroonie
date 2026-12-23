// src/pages/help/settings.jsx
// The Help page's "Settings" section. Help.jsx gathers every file in this
// folder (except parts.jsx) and shows them by order, then id.
import { H2, H3, P, InfoBox, DataTable } from './parts.jsx'

export const id = 'settings'
export const label = 'Settings'
export const order = 260

// ── SETTINGS ────────────────────────────────────
export function Section() {
  return (
    <section id="settings" data-help="">
      <H2>Settings</H2>
      <P>
        Go to <strong>Settings</strong> in the menu to customise the look and default behaviour
        of the admin portal. The cards at the top (Your business, Notices, Shared devices, Your own fields
        and Rules) are kept on the server, so they are the same on every device. So is Your group&apos;s look. The Timeline&apos;s colours and
        defaults below them apply at once and are kept in this browser only.
      </P>
      <P>
        <strong>Notices</strong>, under Your business, are your own push notices for tasks due soon and late (see
        Mobile App, Notices for tasks due and late).
      </P>

      <H3>Your business</H3>
      <P>
        The <strong>Your business</strong> card, at the top of Settings, holds the details of the company behind your
        brand, for the whole group. Owners and admins can change it (Settings Manage); anyone with Settings View can
        read it. It has its own <strong>Save</strong>, and is kept on the server.
      </P>
      <DataTable
        head={['Field', 'What it is for']}
        rows={[
          ['Legal business name', 'The company that looks after your guests\' details, for example One Thai Restaurants Ltd. Left empty, your brand name is used, and the line under the box says so: "Using your brand name: One Thai".'],
          ['Privacy contact email', 'The address your Privacy, Terms and Cookies pages give for questions and data requests. While it is empty the card warns: "Your Privacy page has no address to write to. Add one."'],
          ['Company number', 'Optional. For your Privacy and Terms pages and the footer.'],
          ['Registered office', 'Optional. The company\'s registered address.'],
          ['Newsletter sentence', 'The words next to the newsletter tick box, up to 400 characters. Left empty, the sentence shown in grey is used. Write {brand} for your brand name and {legal_name} for the Legal business name: the hint under the box says what each becomes, and "Guests see:" shows the sentence with the names put in.'],
        ]}
      />
      <P>
        Before saving, the card checks the newsletter sentence. A misspelt placeholder is refused, with the reason
        under the box, for example &quot;{'{brnad}'} isn&apos;t a name we can fill in: use {'{brand}'} or
        {' '}{'{legal_name}'}&quot;. So is a sentence over 400 characters: the card says how many characters to take out,
        and never cuts your words short. Words in braces that look like a name we fill in are refused too, for
        example {'{Brand}'}, {'{brands}'} or {'{year}'} (this box doesn&apos;t fill in the year). Other words in
        braces, such as {'{venue}'}, are left as you typed them.
      </P>
      <P>
        Your brand name itself is set on <strong>Brand &amp; theme</strong>. Where it is empty, your account name is
        used.
      </P>
      <InfoBox type="info">
        These details are not shown to guests yet. The gift voucher shop, loyalty, online orders and your
        website&apos;s Privacy, Terms and Cookies pages start using them in coming updates.
      </InfoBox>

      <H3>Your group&apos;s look</H3>
      <P>
        Pick your colour from the swatches, with the dashed one for any other, or type its code. Then choose
        whether the menu down the left takes <strong>Your colour</strong> or is <strong>Dark</strong>. The office
        shows it at once so you can judge it, but only to you: <strong>Save the look</strong> gives it to
        everyone in your group, on every device. Leaving without saving asks first, then puts the old look back.
      </P>
      <P>
        The main button on each page, the key you are in on the menu and a light tint behind the page all come
        from it. Any colour works. On a light colour the words on a button turn dark, and where the colour is
        used for words it is darkened until it reads. Changing it needs Manage on Settings.
      </P>

      <H3>What the colours mean</H3>
      <P>
        Pages are white, and things that belong together sit on a light tile under a bold heading.
        Three colours mean the same thing on every page, whatever your brand&apos;s colours are: red is
        late or wrong, amber is due or needs a look, green is done. Each comes with its word, so
        nobody has to learn them. The Timeline&apos;s booking colours are your own, below.
      </P>
      <P>
        The phone app keeps the look it had: a grey page, white cards, and a band across the top of
        each card in your brand&apos;s accent colour (Brand &amp; theme → Colours → Accent).
      </P>

      <H3>Booking status colours</H3>
      <P>
        Each of the nine booking statuses has its own tile colour on the Timeline. You can
        customise any status colour from the <strong>Booking status colours</strong> section:
      </P>
      <ol className="space-y-1.5 text-sm text-muted-foreground list-decimal list-inside ml-2 mb-4">
        <li>Tap a status tile (e.g. <em>Confirmed</em>) to expand its editor.</li>
        <li>Choose from the 12 preset pastel swatches, or use the colour picker / hex input for a custom colour.</li>
        <li>Tap <strong>Done</strong> to apply. A border colour is automatically derived from the background you set.</li>
        <li>Use <strong>Reset all</strong> to return every status to the default palette in one tap.</li>
      </ol>
      <InfoBox type="info">
        Status colour changes apply to the Timeline tiles and the status colour reference swatches
        in this Help guide immediately. The booking status labels and their meanings do not change —
        only the visual colour.
      </InfoBox>

      <H3>Timeline background colour</H3>
      <P>
        Change the background colour of the empty canvas area on the Timeline. Six preset swatches
        range from pure white to soft pastels. You can also use the colour picker or type a hex
        value for a precise match. The change applies in real time on the Timeline.
      </P>

      <H3>Closed / unavailable areas colour</H3>
      <P>
        The grey shading that marks closed hours and blocked slots on the Timeline can be
        recoloured here. Six grey and neutral tones are provided, plus a custom picker. The
        shade is always applied at 38% opacity so it stays subtle over any background.
      </P>

      <H3>Opening hour line</H3>
      <P>
        A thick vertical line that runs the full height of the Timeline, marking the point where the
        first sitting of the day opens. Use the toggle to show or hide it, and the colour picker to
        match your brand or make it more visible against your chosen background. Six preset colour
        swatches are available when the line is enabled. The line is on by default.
      </P>

      <H3>Shade closed areas in header row</H3>
      <P>
        When this toggle is on, the same grey shading and diagonal stripes that appear in the table
        rows for closed and last-orders periods are also drawn in the hours header row at the top of
        the Timeline. Off by default — turn it on if you find the header row hard to read against the
        rest of the canvas.
      </P>

      <H3>Timeline defaults</H3>
      <P>
        These settings control how the Timeline opens each time. The Timeline&apos;s own{' '}
        <strong>View</strong> button has most of them too.
      </P>
      <DataTable
        head={['Setting', 'Description']}
        rows={[
          ['Default tile mode', 'Compact (default) — dense, one-line tiles. Detailed — three-line tiles showing name, phone, and table allocation.'],
          ['Compact tile size', 'When in Compact mode, choose S (smallest), M (medium), or L (largest) row and font size.'],
          ['Wide time columns', 'Increases each hour column from 80 px to 120 px wide — useful on large screens or when bookings are closely spaced.'],
          ['Side panel mode', 'When on, the booking drawer opens as a docked right panel. When off, it opens as a floating overlay.'],
          ['Section dividers', 'Show or hide the section label rows (Main Floor, Terrace, etc.) between table groups.'],
          ['Hide inactive', 'Hide cancelled, no-show, and checked-out bookings from the Timeline canvas by default.'],
          ['Timeline hours', 'Set the first and last hour shown on the timeline canvas. Default 09:00–24:00. Narrow it to hide unused hours and make the canvas more compact.'],
        ]}
      />
      <InfoBox type="tip">
        On a large monitor, try Detailed tile mode with Wide time columns for a clear, at-a-glance
        service view. On a tablet at the host stand, Compact S keeps the maximum number of tables
        visible without scrolling.
      </InfoBox>
    </section>
  )
}
