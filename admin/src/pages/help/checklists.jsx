// src/pages/help/checklists.jsx
// The Help page's "Checklists" section. Help.jsx gathers every file in this
// folder (except parts.jsx) and shows them by order, then id.
import { H2, H3, P, DataTable } from './parts.jsx'

export const id = 'checklists'
export const label = 'Checklists'
export const order = 180

// ── CHECKLISTS ──────────────────────────────────
export function Section() {
  return (
    <section id="checklists" data-help="">
      <H2>Checklists</H2>
      <P>
        The <strong>Checklists</strong> page holds each venue&apos;s own lists of jobs: opening, closing, cleaning, or
        anything else that is done every day, week or month. The line under its name says how many are done and which
        are left.
      </P>
      <H3>Two tabs</H3>
      <DataTable
        head={['Tab', 'What it is']}
        rows={[
          ['To do', 'The venue\'s checklists for the day, by who does them. Tap one to open it and tick its jobs, or tap Tick all. Each tick saves at once, so Close only closes it. Ticking the last one marks it Done, with who did it and when.'],
          ['Set up', 'For people with Manage. New checklist asks its name, how often it is done and who does it, then its tasks: add them one at a time or paste a whole list. Tap a checklist to change it; drag checklists and tasks into the order staff see.'],
        ]}
      />
      <H3>How often</H3>
      <P>
        <strong>Every day</strong>, <strong>Every week</strong> or <strong>Every month</strong>. A weekly or monthly
        checklist can be ticked all week or month, and has a day it is <strong>To be done by</strong>: the end of the
        week (Sunday) or of the month, or a day you pick, such as the 15th. Change it on Set up: tap the checklist, pick
        the day and press <strong>Save</strong>.
      </P>
      <DataTable
        head={['When', 'What you see']}
        rows={[
          ['Before its day', 'It waits under Not due yet on To do, with its day ("by Sun 31 Jan"). Nothing counts it as missing. Home lists it under later from 7 days before for a monthly one, 2 days for a weekly one.'],
          ['On its day', 'It is one of the day\'s checks, like a daily one.'],
          ['After its day', 'Late, in red, on To do and on Home, until it is ticked or the week or month ends.'],
        ]}
      />
      <P>
        A month without the day you picked (the 30th of February) takes its last day. Closed on the day it falls on? Pick
        an earlier one: a closed day doesn&apos;t move it.
      </P>
      <H3>More than one person, or past midnight</H3>
      <P>
        Two people can tick the same checklist at once: each tick is kept on its own, so nobody undoes anybody
        else&apos;s. If a tick can&apos;t be saved, the box goes back to how it was and a line says which one: tick it
        again. A checklist you started before midnight stays on its day until you finish. A line on the page says a new
        day has begun, with a button to go to it.
      </P>
      <H3>Made a mistake? Untick it</H3>
      <P>
        Untick any job and the checklist goes back to not done; tick it again to finish it. If <strong>Tick all</strong>{' '}
        was tapped by mistake on the H&amp;S Dashboard, tap <strong>All done</strong> at the top of the card, then{' '}
        <strong>Untick all</strong>.
      </P>
      <H3>Closed days (H&amp;S settings)</H3>
      <P>
        Owners and admins can turn on <strong>No checks on days a venue is closed</strong> in{' '}
        <strong>H&amp;S settings</strong>, General (the button on Food safety, Checklists and the H&amp;S Dashboard). It is
        for every venue. On a day a venue is closed:
      </P>
      <DataTable
        head={['What', 'On a closed day']}
        rows={[
          ['Daily checklists', 'Not needed. They go last on To do, under Not needed: closed on this day. You can still tick them.'],
          ['Weekly and monthly checklists', 'Still to be done by their day.'],
          ['Fridge, freezer, holding and cooking checks', 'Not needed. A line says the venue is closed; anything you record still counts.'],
          ['Overview H&S tiles', 'The day shows as Closed instead of red or amber. A reading out of range still shows as needing an action.'],
        ]}
      />
      <P>
        The days come from each venue&apos;s <strong>Booking hours</strong>: its week, its special dates and its closures,
        such as Christmas. A venue with none set counts as open every day.
      </P>
    </section>
  )
}
