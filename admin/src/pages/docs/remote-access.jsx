// src/pages/docs/remote-access.jsx
// The Docs page's "Remote access" section. Docs.jsx gathers every file in this
// folder (except parts.jsx) and shows them by order, then id.
import { DataTable, H2, H3, InfoBox, Mono, P } from './parts.jsx'

export const id = 'remote-access'
export const label = 'Remote access'
export const order = 315

export function Section() {
  return (
    <section id="remote-access" data-doc="">
      <H2>Remote access</H2>
      <P>
        Migration 239 (3 Dec 2026). Store tech &rarr; Remote access (<Mono>/pos/remote</Mono>, module{' '}
        <Mono>remote_access</Mono> in the <Mono>pos</Mono> group: View sees devices and sessions, Use connects,
        Manage links, renames, sets consent, removes, ends others&apos; sessions; owner / admin manage by default)
        shows a venue&apos;s Android tablets (the Macaroonie Player app 1.4) and Windows PCs (Macaroonie Remote) and opens a
        viewer per device (<Mono>/pos/remote/:id</Mono>). The rules shared by the API, the viewer and the
        Android agent are in <Mono>shared/remote.js</Mono> (messages, end reasons, timings, qualities,{' '}
        <Mono>cleanInput()</Mono>, <Mono>createGestureRecorder()</Mono>, <Mono>isOnline()</Mono>).
      </P>
      <DataTable
        head={['Table', 'What']}
        rows={[
          ['remote_agents', 'A linked device: venue, name, platform android | windows, consent ask | unattended, secret_hash (sha256 of the device\'s secret, NULL when unlinked), info jsonb (what it said in hello: OS, model / hostname, screens, version, control, sharing), connected + conn_id (the live link\'s id, so an old link closing doesn\'t mark a newer one offline), last_seen_at, removed_at.'],
          ['remote_pairings', 'Codes a device shows until linked: code_hash (unique; the code is also checked against pos_pairings and screen_pairings by linkCodeTaken()), secret_hash, platform, device_info, expires_at (15 min), then claimed_at, agent_id, tenant_id. tenant_id is NULL until claimed (its RLS policy lets system mode find it by code).'],
          ['remote_sessions', 'Every session: agent, venue, started_by (auth0 sub; on a shared device the office PIN person\'s own), started_by_name, view_only, asked, started_at, accepted_at, seen_at (written every SEEN_EVERY_SECS by the viewer\'s process), ended_at, end_reason viewer | device | declined | no_answer | offline | lost | removed. One open session per device (index on ended_at IS NULL).'],
        ]}
      />
      <H3>Linking and the device&apos;s link</H3>
      <P>
        A device asks for a code with <Mono>POST /remote-api/pairings</Mono> (public, rate limited:{' '}
        <Mono>{'{ platform, device }'}</Mono> &rarr; <Mono>{'{ id, code, secret }'}</Mono>) and polls{' '}
        <Mono>GET /remote-api/pairings/:id</Mono> with <Mono>Authorization: Pairing &lt;secret&gt;</Mono> until{' '}
        <Mono>linked</Mono>, which names its agent id. Staff link it with{' '}
        <Mono>POST /api/pos/remote/venues/:venueId/link</Mono> (<Mono>{'{ code, name, consent }'}</Mono>, or{' '}
        <Mono>agent_id</Mono> for one already here, removed ones included: it takes the code&apos;s secret and keeps
        its name and consent). The device then opens <Mono>/ws?remote_agent=&lt;id&gt;&amp;secret=&lt;secret&gt;</Mono>{' '}
        (<Mono>openAgent()</Mono> in <Mono>services/remoteRelay.js</Mono>; a wrong secret closes 4003, a removed
        device 4004, which makes the device forget its link), sends <Mono>hello</Mono> with its info, and pings every
        25 s. <Mono>GET /remote-api/me</Mono> and <Mono>POST /remote-api/disconnect</Mono> take{' '}
        <Mono>Authorization: Remote id.secret</Mono>. Online = connected and seen within <Mono>ONLINE_SECS</Mono> (90).
        Both check the device with <Mono>verifyAgent()</Mono> (<Mono>services/remoteSvc.js</Mono>), which keeps a
        linked device&apos;s row for 15 s per process (<Mono>forgetAgent()</Mono> drops it at once on a change). Only
        devices that exist are kept: an id nobody has is asked of the database each time, so ids a caller makes up
        never grow the cache (outstanding 283, 19 Dec 2026).
      </P>
      <H3>Sessions and the relay</H3>
      <P>
        <Mono>POST /api/pos/remote/agents/:id/sessions</Mono> (Use; <Mono>{'{ view_only }'}</Mono>) writes the
        session and answers 201 <Mono>{'{ session, token }'}</Mono>, or 409 with code <Mono>offline</Mono>,{' '}
        <Mono>busy</Mono> or <Mono>unlinked</Mono>. The token is a signed link of kind <Mono>remote_view</Mono>{' '}
        (<Mono>services/previewLinks.js</Mono>), valid two minutes and only for the person who started the session (one already allowed or ended can&apos;t be opened again); the viewer opens{' '}
        <Mono>/ws?remote_view=&lt;token&gt;</Mono> (<Mono>openViewer()</Mono>). The viewer&apos;s process owns the
        session: it sends the device <Mono>session.request</Mono> (who, group, view only, ask), waits{' '}
        <Mono>ASK_SECS</Mono> (45) for an answer when the device asks first or <Mono>ANSWER_SECS</Mono> (15) when it
        doesn&apos;t, writes <Mono>accepted_at</Mono>, and from then passes the device&apos;s JPEGs to the viewer and the
        viewer&apos;s input (each event through <Mono>cleanInput()</Mono>; nothing at all in view only) to the device.
        Flow control: the device sends the next picture only after the viewer&apos;s <Mono>ack</Mono> (or after 3 s),
        and skips unchanged screens. For an Android tablet, pointer and wheel events are turned into gestures (tap,
        press, swipe) by <Mono>createGestureRecorder()</Mono> on the server; <Mono>nav</Mono> passes only to tablets,{' '}
        <Mono>sas</Mono> only to PCs. The device&apos;s link and the viewer&apos;s may be on different API processes:
        everything for a device goes to Redis channel <Mono>macaroonie:remote:a:&lt;agent&gt;</Mono>, for a viewer to{' '}
        <Mono>macaroonie:remote:v:&lt;session&gt;</Mono> (first byte 0 = JSON, 1 = a picture), and a process
        subscribes only to the links it holds. <Mono>endStaleSessions()</Mono> (the job <Mono>jobs/remote-sessions.js</Mono>, every minute) closes
        sessions whose <Mono>seen_at</Mono> is older than <Mono>STALE_SECS</Mono> (120) as <Mono>lost</Mono>, and
        the job tells each device through <Mono>stopSession()</Mono>.
      </P>
      <DataTable
        head={['Route', 'What']}
        rows={[
          ['GET /api/pos/remote/venues/:venueId', 'View: { agents, removed, sessions (last 100), setup_url, can_use, can_manage } (a platform admin\'s full flags only in person: platformAdminInPerson()).'],
          ['POST /api/pos/remote/venues/:venueId/link', 'Manage: link a code (above).'],
          ['GET /api/pos/remote/agents/:id', 'View: one device with venue_name, its open session and can_use (the viewer page).'],
          ['PATCH /api/pos/remote/agents/:id', 'Manage: { name, consent }; tells the device (type settings).'],
          ['DELETE /api/pos/remote/agents/:id', 'Manage: removed_at, secret cleared, its open session ended (removed), the device told (removed).'],
          ['POST /api/pos/remote/agents/:id/sessions', 'Use: start a session (above). On a shared device the session is the office PIN person\'s (started_by their sub, started_by_name their name, the viewer token their sub), never the account\'s (18 Dec 2026); a till PIN person can\'t start one (office_pin_needed).'],
          ['POST /api/pos/remote/sessions/:id/end', 'Manage, or the person who started it: end a session. On a shared device both are the person switched in (actorSub(), permissionLevel()), and a platform admin passes only in person (platformAdminInPerson()), never for whoever is switched in on their device.'],
          ['/remote-api/setup, /remote-api/windows/install.ps1, /remote-api/windows/setup.cmd', 'Public: the PC setup page (pos.<root>/remote redirects there) and the installer files, with the API address filled in (services/remoteInstall.js).'],
        ]}
      />
      <H3>Macaroonie Remote for Windows</H3>
      <P>
        <Mono>remote/windows/</Mono>: <Mono>MacaroonieRemote.cs</Mono> (C# 5, compiled on the PC by the .NET
        Framework 4 <Mono>csc.exe</Mono> Windows ships, so there is no program file to sign) travels inside{' '}
        <Mono>install.ps1</Mono>, which <Mono>setup.cmd</Mono> runs elevated. The installer puts it in{' '}
        <Mono>%ProgramData%\Macaroonie\Remote</Mono>, registers the service <Mono>MacaroonieRemote</Mono>{' '}
        (Macaroonie remote; automatic, LocalSystem, restarted on failure), links it (<Mono>--link</Mono> prints the
        code) and on a rerun offers keep / link again / remove (<Mono>MACAROONIE_REMOTE_CHOICE</Mono> without a
        console). The service keeps the link and starts the agent (<Mono>--agent</Mono>) as SYSTEM in the console
        session (<Mono>WTSGetActiveConsoleSessionId</Mono>, <Mono>DuplicateTokenEx</Mono>,{' '}
        <Mono>SetTokenInformation(TokenSessionId)</Mono>, <Mono>CreateProcessAsUser</Mono> suspended into a job
        object), starting it again when the console session changes. The agent follows the input desktop
        (<Mono>OpenInputDesktop</Mono> / <Mono>SetThreadDesktop</Mono>), so sign-in, the lock screen and UAC prompts
        show and take input; it takes pictures with <Mono>CopyFromScreen</Mono> (BitBlt as the fallback), plays input
        with <Mono>SendInput</Mono>, and asks for Ctrl+Alt+Del through a named event the service answers with{' '}
        <Mono>SendSAS</Mono>. Its question window and the connected bar (hidden from its own pictures with{' '}
        <Mono>WDA_EXCLUDEFROMCAPTURE</Mono>) are WinForms. Log: <Mono>remote.log</Mono> beside it.{' '}
        <Mono>.github/workflows/remote-windows.yml</Mono> runs the real installer on GitHub&apos;s Windows machines
        (Windows PowerShell 5.1 and 7) against a stand-in API (<Mono>remote/test/windows/</Mono>): link, pictures,
        exact mouse places, typing into Notepad, the question window, restarts, keep, uninstall.
      </P>
      <H3>Remote support in the Android app</H3>
      <P>
        <Mono>android-app/modules/remote-support/</Mono> is a local Expo module: <Mono>RemoteCaptureService</Mono>{' '}
        (MediaProjection in a foreground service of type <Mono>mediaProjection</Mono>; JPEGs at the asked width and
        quality, a version number so unchanged screens are skipped; resized, not recreated, on rotation) and{' '}
        <Mono>RemoteInputService</Mono> (an AccessibilityService: <Mono>dispatchGesture</Mono>, global actions for
        Back / Home / Recent apps / Notifications, <Mono>ACTION_SET_TEXT</Mono> for typing). The logic is plain
        JavaScript, <Mono>android-app/remote/agent.js</Mono> (<Mono>createRemoteAgent()</Mono> with its native,
        WebSocket, fetch and storage passed in, tested by <Mono>android-app/test/remote-agent.test.mjs</Mono>);{' '}
        <Mono>remote/ui.js</Mono> draws the Remote support page (from the Picker), the question and the connected bar
        with Stop over the app, which keeps running. <Mono>remote/native.js</Mono> answers &quot;not here&quot; when
        the module is missing (Expo Go, an older build). The Android workflow&apos;s native job builds a debug APK
        with Gradle and checks the merged manifest has the services and permissions.
      </P>
      <InfoBox type="warn">
        Tested: the API with two processes and Redis, the viewer in Chromium against the real tablet agent with a
        pretend Android and a pretend PC, Macaroonie Remote on GitHub&apos;s Windows Server machines. Not yet tried on a
        real Android tablet or a real venue PC.
      </InfoBox>
    </section>
  )
}
