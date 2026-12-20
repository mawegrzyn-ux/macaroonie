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
        <strong> Testing</strong> from the sidebar&apos;s platform list and tap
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
        the colour alone), when and by whom that run was recorded, what it tested, and how many
        changes there have been since. A check that has never been run says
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
      <P>
        Tap <strong>Record a run</strong> on the check. The panel asks for:
      </P>
      <DataTable
        head={['Field', 'What goes in it']}
        rows={[
          ['Result', 'Passed (it did what the check proves), Failed, Partly passed (some of it did), or Could not run. The notes say what went wrong or why'],
          ['What was tested', 'A commit (the commit the server runs now is filled in), an app version (Office 1.4.0, Player 2.1.0), or a hub version as the Tech board shows it'],
          ['Where', 'A venue, a device, a printer model: whatever the check\u2019s evidence line asks for'],
          ['Notes', 'What you saw, up to 5,000 characters'],
          ['Evidence', 'Take a photo (the camera on a tablet or phone) or Add files: up to 10 files a run, 10 MB each'],
        ]}
      />
      <P>
        Each file shows its name and size with <strong>Remove</strong> before you save. Evidence
        can be a photo or screenshot (PNG, JPG, GIF or WebP), a PDF, a JSON file or plain text
        (<Mono>.txt</Mono>, <Mono>.log</Mono>). A web page, an SVG picture or any other kind of
        file is refused, also when it is renamed to look like a picture: the server reads what each
        file holds, not only its name. A phone&apos;s HEIC photo can be saved as a JPG first. One
        save sends at most 29 MB of files: save with some of them, then add the rest with
        <strong> Correct</strong>. Nothing is kept until you tap <strong>Save the run</strong>;
        when the server refuses a file, it says which and why and keeps nothing of that save.
      </P>
      <InfoBox type="warn">
        Evidence is kept privately and only platform admins can open it, because a printed
        receipt can show a real venue&apos;s details. Recording a run, correcting or deleting one,
        and opening its files need you signed in in person: not through a connector, and not
        with someone switched in by PIN on a shared tablet.
      </InfoBox>

      <H3>Correct or delete a run</H3>
      <P>
        <strong>Correct</strong> on a run opens the same panel with what it holds: change any
        field, keep or drop its files (a dropped file is marked removed when you save; tap
        <strong> Keep</strong> to keep it after all) and add new ones. The run then says who
        corrected it and when. <strong>Delete</strong> asks first, and removes the run with its
        files. Anyone can correct or delete their own run; a run another platform admin recorded
        asks you to confirm first, and names who recorded it.
      </P>
      <P>
        Tap a picture&apos;s name to see it in the run; any other file downloads.
      </P>

      <H3>Changes since the last run</H3>
      <P>
        Each check names its areas (the printer trial names hub and till) or the folders it
        covers. When a run is saved, and within a minute of a deploy, the page counts the merges on
        <strong> main</strong> since the commit the last run tested that changed a file in those
        areas, and lists them with their titles, commits and days: &ldquo;3 changes since last
        run&rdquo;. A check with changes is worth running again. It is counted from the
        server&apos;s own copy of the code, so it needs no GitHub key.
      </P>
      <DataTable
        head={['It says', 'Why']}
        rows={[
          ['No changes since last run', 'Nothing in its areas has merged since the commit it tested'],
          ['At least N changes', 'The server\u2019s copy of the history is cut short, so there may be more'],
          ['Counted from the run\u2019s date', 'The last run tested an app or hub version, or a commit the server\u2019s history does not have, so merges are counted from the day it was recorded'],
          ['Changes not counted', 'The check covers no part of the code (a browser check of any change): the line says why'],
          ['Never run', 'There is no run to count from yet'],
          ['Not counted', 'The server could not read its history; the line says why. It is tried again after the next deploy or run'],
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
