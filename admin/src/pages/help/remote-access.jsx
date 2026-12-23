// src/pages/help/remote-access.jsx
// The Help page's "Remote access" section. Help.jsx gathers every file in this
// folder (except parts.jsx) and shows them by order, then id.
import { DataTable, H2, H3, InfoBox, Mono, P } from './parts.jsx'

export const id = 'remote-access'
export const label = 'Remote access'
export const order = 385

export function Section() {
  return (
    <section id="remote-access" data-help="">
      <H2>Remote access</H2>
      <P>
        Store tech, <strong>Remote access</strong> lets someone in the office see a venue&apos;s Android tablets
        and Windows PCs and, when allowed, use them from a distance: to help a manager with the till, a kitchen
        screen or the back office PC without driving there. Each device is linked once by the six-letter code it
        shows. Every session is recorded, and the device always shows who is connected, with a Stop button.
      </P>

      <H3>Linking a Windows PC</H3>
      <P>
        On the PC, open the address shown under <strong>How to add one</strong> (<strong>How to add another device</strong> once there is one; it is{' '}
        <Mono>pos.macaroonie.com/remote</Mono>) and download Macaroonie Remote. Open the file from your downloads;
        if Windows says <em>Windows protected your PC</em>, press <strong>More info</strong> then{' '}
        <strong>Run anyway</strong>, and answer <strong>Yes</strong> when it asks to allow changes. It sets
        itself up as the Windows service <em>Macaroonie remote</em>, which starts with the computer, then shows
        a code. Press <strong>Link a device</strong>, type the code, give it a name (Back office PC) and choose
        whether it asks first (below). Running the file again on a linked PC offers to keep it (and update
        it), link it again with a new code, or remove it. Windows 10 and 11 are supported.
      </P>

      <H3>Linking an Android tablet</H3>
      <P>
        In the Macaroonie Player app (version 1.4 or later), tap five times in the top left corner, then{' '}
        <strong>Remote support</strong>, then <strong>Link this tablet</strong>. It shows the code to type in
        Link a device. The same page says whether the tablet is online, whether it asks first, and two things
        Android decides:
      </P>
      <ul className="list-disc list-inside text-sm text-muted-foreground ml-2 mb-4 space-y-1">
        <li><strong>Control</strong>: to be used from a distance (not just seen), switch on <em>Macaroonie remote support</em> in Android&apos;s Accessibility settings. The page&apos;s button takes you there. Without it, Store tech can only watch.</li>
        <li><strong>Screen sharing</strong>: Android asks someone at the tablet to tap <em>Start now</em> each time the screen is shared. <strong>Keep screen sharing on</strong> lets Store tech connect without anyone there, until the tablet restarts.</li>
      </ul>

      <H3>Asking first or connecting without asking</H3>
      <P>
        Each device is set to <strong>Ask first</strong> or <strong>Don&apos;t ask</strong> (when linking, and in
        its settings). Asking first, the device shows <em>Allow remote support?</em> with who wants to connect;
        nothing happens until someone there taps <strong>Allow</strong>, and the question closes by itself after
        about 40 seconds. Don&apos;t ask suits a PC in an empty office: the session starts at once. Either way,
        while connected the device shows a bar saying who is connected, with <strong>Stop</strong>, which ends
        the session for good (a new one has to start again).
      </P>

      <H3>Connecting to a device</H3>
      <P>
        Press <strong>Connect</strong> beside an online device, then <strong>Connect</strong> again on its page.
        Tick <strong>Only watch</strong> first to see the screen without sending anything. Once connected:
      </P>
      <DataTable
        head={['What', 'How']}
        rows={[
          ['Click or tap', 'Click the picture. On a tablet, a press and hold is a long press, and dragging is a swipe.'],
          ['Right click, scroll', 'Right mouse button and the mouse wheel (PCs; the wheel scrolls a tablet too).'],
          ['Keys', 'Click the picture first, then type: keys and shortcuts like Ctrl+C go to a PC; on a tablet, letters, Enter and Backspace go into the box that has the focus.'],
          ['Type words', 'Words sent in one go into the box that has the focus (handy from a phone or tablet, whose own keyboard doesn\'t reach the picture). Tablets also get Enter and Delete buttons here.'],
          ['Back, Home, Recent apps, Notifications', 'A tablet\'s own buttons.'],
          ['Ctrl+Alt+Del', 'A PC\'s lock screen or sign-in.'],
          ['Screen 1, Screen 2', 'A PC with two screens: which one to see.'],
          ['Picture', 'Faster, Normal or Sharper: a smaller picture is quicker on a slow connection.'],
          ['Full screen', 'The picture fills the screen. Again to leave.'],
          ['Disconnect', 'Ends the session. Leaving the page ends it too.'],
        ]}
      />
      <InfoBox type="info">
        One person at a time: while someone is connected, the page says who, and others can&apos;t
        connect until they finish. Sign-in screens, user switches and Windows prompts for permission all show and
        can be used, because Macaroonie Remote runs as part of Windows.
      </InfoBox>

      <H3>Device settings and removing a device</H3>
      <P>
        <strong>Settings</strong> beside a device changes its name and whether it asks first. <strong>Link it again</strong>{' '}
        takes a new code from the same PC or tablet (after it was set up again or disconnected) and keeps its name and
        settings. <strong>Take it off</strong> (it asks first) means nobody can connect to it from then on, and ends any
        session going on. It is then listed at the end of the page, where it can be linked again with a new code.
      </P>

      <H3>The record of remote sessions</H3>
      <P>
        <strong>Who has looked</strong> lists the last 100 sessions at the venue: when, who, which device, whether they
        watched it, controlled it or only tried to, how long, and how it ended (disconnected from here, stopped at the
        device, not allowed, nobody answered, the connection was lost, the device removed). A session still going shows{' '}
        <strong>End it</strong> for anyone who manages remote access.
      </P>

      <H3>Who can use remote access</H3>
      <DataTable
        head={['Level', 'What they can do']}
        rows={[
          ['View', 'See the devices, whether they are online, and the record of sessions.'],
          ['Use', 'Connect to the devices, see and control them.'],
          ['Manage', 'Also link devices, rename them, decide whether they ask first, take them off, and end someone else\'s session.'],
        ]}
      />
      <P>
        Owners and admins manage remote access to start with; nobody else has it until their role is given it in
        Roles and access. Give Use only to people you would trust with the devices&apos; screens: whoever is connected
        sees what is on them.
      </P>
      <P>
        On a shared device (Shared devices and PINs), connecting asks <strong>Who is this?</strong> and the
        session is yours: the record and the device show your name, not the account signed in on the device.
        Ending someone else&apos;s session there needs Manage for you, even on a device an owner or a platform
        admin signed in; your own session you can always end.
      </P>
    </section>
  )
}
