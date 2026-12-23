// src/pages/help/testing-manual.jsx
// The Help page's "Testing: manual checks" section: the Testing page's
// Manual checks tab, for platform admins (docs/TESTING.md Part 2, step C3):
// the checks done by hand, recording a run with its evidence, correcting and
// deleting a run, and the changes since a check's last run. Help.jsx gathers
// every file in this folder (except parts.jsx) and shows them by order, then id.
import { H2, H3, P, Mono, InfoBox, DataTable } from './parts.jsx'

export const id = 'testing-manual'
export const label = 'Testing: manual checks (platform admins)'
export const order = 538

export function Section() {
  return (
    <section id="testing-manual" data-help="">
      <H2>Testing: manual checks (platform admins)</H2>
      <P>
        Some checks can only be done by a person: printing on a real printer, a phone app on a
        real phone, the simulator&apos;s acceptance runs, a browser check of a change. The
        Testing page&apos;s <strong>Manual checks</strong> tab lists each of them with its steps,
        keeps a record of every run with its photos and files, and says how much the code they
        check has changed since the last run. Only platform admins see it. Open
        <strong> Testing</strong> from the menu&apos;s Platform section and tap
        <strong> Manual checks</strong>.
      </P>
      <InfoBox type="info">
        The checks themselves are written in the code (the test registry), changed by pull
        request like any test, so their steps stay beside the code they check. The page records
        runs; it never runs anything.
      </InfoBox>

      <H3>The list</H3>
      <P>
        Each check shows its name, its status, its last result as a word in its colour (never
        the colour alone), when and by whom that run was recorded and what it tested, and how
        many changes there have been since. A check that has never been run says
        <strong> Never run</strong>.
      </P>
      <DataTable
        head={['Status', 'What it means']}
        rows={[
          ['Ready', 'Its steps are written. Record a run each time you do it'],
          ['Parked', 'Waiting on the work it checks (its design document says why). Its steps are written for when it is picked up'],
          ['Steps to write', 'What it proves and the evidence it needs are written; its steps are not yet (the Office and Player apps on a real phone)'],
          ['Not built yet', 'What it checks is still to be built. Its steps are written for when it is'],
        ]}
      />

      <H3>A check</H3>
      <P>
        Tap a check to open it (each has its own address, <Mono>/testing/manual/hub-printer-trial</Mono>{' '}
        for example, so a link can be shared). It shows what it proves, where it is written up,
        the tool it runs and its command when it has one, what it needs, the areas whose changes
        make it due, the evidence it needs, and its steps in order. Below are
        <strong> Changes since the last run</strong> and its runs, newest first: the last 20 show,
        with how many it has. Runs are kept 13 months.
      </P>

      <H3>Record a run</H3>
      <ol className="list-decimal ml-5 space-y-2 text-sm text-muted-foreground mb-4">
        <li>Open the check and do its steps.</li>
        <li>Tap <strong>Record a run</strong> on the check.</li>
        <li>Tap the result: <strong>Passed</strong>, <strong>Failed</strong>, <strong>Partly passed</strong> or <strong>Could not run</strong>.</li>
        <li>Check <strong>What was tested</strong> (the commit the server runs now is filled in), and fill in <strong>Where</strong> and <strong>Notes</strong>.</li>
        <li>Tap <strong>Take a photo</strong> or <strong>Add files</strong> for the evidence the check asks for. Each file shows its name, its size and <strong>Remove</strong>.</li>
        <li>Tap <strong>Save the run</strong>. The run shows at the top of the check&apos;s runs.</li>
      </ol>
      <P>
        The panel asks for:
      </P>
      <DataTable
        head={['Field', 'What goes in it']}
        rows={[
          ['Result', 'Passed (it did what the check proves), Failed, Partly passed (some of it did), or Could not run. The notes say what went wrong or why'],
          ['What was tested', 'A commit (the commit the server runs now is filled in), an app version (Office 1.4.0, Player 2.1.0), or a hub version as the Device status page shows it'],
          ['Where', 'A venue, a device, a printer model: whatever the check\u2019s evidence line asks for'],
          ['Notes', 'What you saw, up to 5,000 characters'],
          ['Evidence', 'Take a photo (the camera on a tablet or phone) or Add files: up to 10 files a run, 10 MB each'],
        ]}
      />
      <P>
        Each file shows its name and size with <strong>Remove</strong> before you save. A photo
        taken with <strong>Take a photo</strong> on an iPad or iPhone, which always arrives as
        <Mono> image.jpg</Mono>, is named for the check instead (<Mono>hub-printer-trial photo
        1.jpg</Mono>, then 2, 3 ...), so the run&apos;s photos can be told apart. Evidence can be a
        photo or screenshot (PNG, JPG, GIF or WebP), a PDF, a JSON file or plain text
        (<Mono>.txt</Mono>, <Mono>.log</Mono>; text saved as UTF-16 on Windows is kept too). A web
        page, an SVG picture or any other kind of file is refused, also when it is renamed to look
        like a picture: the server reads what each file holds, not only its name. A phone&apos;s
        HEIC photo can be saved as a JPG first. One save sends at most 29 MB of files: save with
        some of them, then add the rest with <strong> Correct</strong>. Nothing is kept until you
        tap <strong>Save the run</strong>; when the server refuses a file, it says which and why
        and keeps nothing of that save.
      </P>
      <P>
        If the connection drops while saving, the panel says the save did not reach the server or
        its answer was lost, and reads the runs again: check the runs below before saving again,
        as it may already be saved. When the list can&apos;t be read again in the background, the
        page stays as it is (and so does an open panel, with what you typed and picked) and says
        <strong> Could not refresh the list</strong>, with <strong>Try again</strong>.
      </P>
      <InfoBox type="warn">
        Evidence is kept privately and only platform admins can open it, because a printed
        receipt can show a real venue&apos;s details. Recording a run, correcting or deleting one,
        and opening its files need you signed in in person: not through a connector, and not
        with someone switched in by PIN on a shared tablet.
      </InfoBox>

      <H3>Correct or delete a run</H3>
      <ol className="list-decimal ml-5 space-y-2 text-sm text-muted-foreground mb-4">
        <li>Tap <strong>Correct</strong> on the run. The same panel opens with what the run holds.</li>
        <li>Change any field. Tap <strong>Remove</strong> on a file to drop it (tap <strong>Keep</strong> to keep it after all), and add new files.</li>
        <li>Tap <strong>Save the correction</strong>. On a run another platform admin recorded, the panel names who recorded it and asks first: tap <strong>Yes, save the correction</strong>.</li>
      </ol>
      <P>
        The run then says who corrected it and when. If someone else corrected the run after your
        page loaded it, your correction is not saved: the panel opens again on the run as it is
        now and says who corrected it and when, so you make your change on that and never undo
        theirs. <strong>Delete</strong> always asks first, and removes the run with its files; on
        a run another platform admin recorded it names who recorded it. Your own run is corrected
        at once.
      </P>
      <P>
        Tap a picture&apos;s name to see it in the run; any other file downloads.
      </P>

      <H3>Changes since the last run</H3>
      <P>
        Each check names its areas (the printer trial names hub and till) or the folders it
        covers. Within a minute of a run being saved, corrected or deleted, and of a deploy, the
        page counts the merges on <strong> main</strong> since the commit the last run tested that
        changed a file in those areas (a file moved out of an area, and a database change named
        for one, count too), and lists them with their titles, commits and days: &ldquo;3 changes
        since last run&rdquo;. Until then it says <strong>Not counted yet</strong>. A check with
        changes is worth running again. When the run tested a pull request&apos;s branch before it
        merged, that merge counts only for what the branch changed after the commit tested. It is
        counted from the server&apos;s own copy of the code, so it needs no GitHub key.
      </P>
      <DataTable
        head={['It says', 'Why']}
        rows={[
          ['No changes since last run', 'Nothing in its areas has merged since the commit it tested'],
          ['Not counted yet', 'A run was just saved, corrected or deleted, or the server just changed: it is counted within a minute'],
          ['At least N changes', 'The server\u2019s copy of the history is cut short before the run, so there may be more'],
          ['No changes found (the history is cut short)', 'None found, but the server\u2019s copy of the history stops before the run, so there may be some. Shown in grey, not green'],
          ['Counted from the run\u2019s date', 'The last run tested an app or hub version, or a commit the server\u2019s history does not have, so merges are counted from the day it was recorded'],
          ['Changes not counted', 'The check covers no part of the code (a browser check of any change): the line says why'],
          ['Never run', 'There is no run to count from yet'],
          ['Not counted', 'The server could not read its history; the line says why. It is tried again every 10 minutes'],
        ]}
      />
      <P>
        Nothing is mailed about manual checks.
      </P>

      <H3>On the Tests tab</H3>
      <P>
        The Tests tab counts the manual checks as a group, <strong>Manual checks</strong>, one
        check each. A manual check there links to its page here with
        <strong> Done by hand</strong>.
      </P>
    </section>
  )
}
