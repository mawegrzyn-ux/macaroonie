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
        <strong>Settings</strong> has a part for each thing, along the top. <strong>Your business</strong>, <strong>Look</strong>,{' '}
        <strong>Your own fields</strong>, <strong>Rules</strong> and <strong>Shared devices</strong> are the same for everyone in your
        group. <strong>My notices</strong> and your office PIN are yours alone. <strong>This device</strong> changes how the Timeline
        looks on the computer or tablet in front of you, and nowhere else.
      </P>

      <H3>Your business</H3>
      <P>
        The company behind your brand. Changing it needs Manage on Settings, and <strong>Save</strong> keeps it.
      </P>
      <DataTable
        head={['Field', 'What it is for']}
        rows={[
          ['Legal business name', 'The company that looks after your guests\' details, for example One Thai Restaurants Ltd. Left empty, your brand name is used, and the line under the box says so: "Using your brand name: One Thai".'],
          ['Email for questions about privacy', 'The address your Privacy, Terms and Cookies pages give. While it is empty the page says so.'],
          ['Company number', 'Optional. For your Privacy and Terms pages and the footer.'],
          ['Registered office', 'Optional. The company\'s registered address.'],
          ['The newsletter tick box', 'What it says beside the box, up to 400 characters. Left empty, the sentence shown in grey is used. Write {brand} for your brand name and {legal_name} for the legal business name. "Guests see" shows it with the names put in.'],
        ]}
      />
      <P>
        A name in braces that can&apos;t be filled in is refused, with the reason under the box, and so is a sentence over 400
        characters. Your words are never cut short.
      </P>
      <P>
        Your brand name itself is set on <strong>Brand &amp; theme</strong>. Where it is empty, your account name is
        used.
      </P>
      <InfoBox type="info">
        Guests see these as soon as you save them: at the foot of every email, in the boxes they tick when they
        order online, buy a voucher or join loyalty, and in the small print of your website. Fill them in as they
        should be read.
      </InfoBox>

      <H3>Your group&apos;s look</H3>
      <P>
        Under <strong>Look</strong>, tap a colour, or the dashed one for any other, or type its code. Then choose
        whether the menu down the left takes <strong>Your colour</strong> or is <strong>Dark</strong>. The office
        shows it at once so you can judge it, but only to you: <strong>Save the look</strong> gives it to
        everyone in your group. Leaving without saving asks first, then puts the old look back.
      </P>
      <P>
        Any colour works. On a light one the words on a button turn dark, and where the colour is used for words it is
        darkened until it reads.
      </P>

      <H3>Your own fields</H3>
      <P>
        Something you want to note that isn&apos;t there yet, such as a supplier&apos;s payment terms. Under{' '}
        <strong>Your own fields</strong>, tap <strong>Add a field</strong> beside customers, staff, suppliers or inventory items, name it
        and pick its kind: text, a number, yes or no, a date, or one of a list. Tap a field to change its name, its choices or its
        help, or to delete it. Deleting one takes what was filled in with it. A field keeps its kind once it is made.
      </P>
      <P>
        The field then shows on each customer, staff member, supplier or item, in reports, and to Pepper. Changing the fields of
        one of these needs Manage on it.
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
        each card in your brand&apos;s accent colour (Brand &amp; theme, Colours and fonts, Accent).
      </P>

      <H3>Booking status colours</H3>
      <P>
        Under <strong>This device</strong>, tap a kind of booking, then one of the colours, or the last one for any other.
        It changes at once, here only. <strong>Back to the usual ones</strong> undoes them all.
      </P>

      <H3>How the Timeline looks on this device</H3>
      <P>
        Everything under <strong>This device</strong> applies as you tap it: there is nothing to save. The Timeline&apos;s own{' '}
        <strong>View</strong> button has most of it too.
      </P>
      <DataTable
        head={['Setting', 'What it does']}
        rows={[
          ['Bookings are drawn', 'Small: one line each. With details: the name, phone and tables too.'],
          ['How small', 'For small bookings: smallest fits the most tables on a tablet.'],
          ['Hours shown', 'The first and last hour on the Timeline. Leave out the hours you are closed.'],
          ['Wide hours', 'Half as wide again, for placing a booking to the minute.'],
          ['A booking opens beside the Timeline', 'Off: it opens over it.'],
          ['Tables in their sections', 'A heading for each section, such as Terrace.'],
          ['Leave out cancelled and no show', 'Only the bookings still coming or here.'],
          ['Behind the bookings, Closed hours', 'The two background colours.'],
          ['Shade closed hours in the row of hours too', 'Carries the shading up into the hours along the top.'],
          ['A line where the first sitting starts', 'And its colour.'],
        ]}
      />
    </section>
  )
}
