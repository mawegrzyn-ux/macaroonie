// src/pages/help/venues.jsx
// The Help page's "Managing Venues" section. Help.jsx gathers every file in this
// folder (except parts.jsx) and shows them by order, then id.
import { H2, H3, P, InfoBox } from './parts.jsx'

export const id = 'venues'
export const label = 'Managing Venues'
export const order = 50

// ── VENUES ──────────────────────────────────────
export function Section() {
  return (
    <section id="venues" data-help="">
      <H2>Managing Venues</H2>
      <P>
        A venue is one place you run. Each has its own tables, opening hours and booking rules. <strong>Venues</strong>{' '}
        lists them, with how many tables each has and links to its Tables and Booking hours. Tap{' '}
        <strong>Change</strong> on one for its name, time zone and the rest. Its address and phone number are on your website:
        open <strong>Website</strong>, pick the venue, then <strong>Find us</strong> and <strong>Contact</strong>.
      </P>

      <H3>Creating a venue</H3>
      <ol className="space-y-2 text-sm text-muted-foreground list-decimal list-inside ml-2 mb-4">
        <li>Go to <strong>Venues</strong> and tap <strong>New venue</strong>.</li>
        <li>Start from nothing, or from a venue you have, to copy it.</li>
        <li>Go through the steps. The name, the address and the time zone come first.</li>
        <li>Check it on the last step and create it. See Setting up a new venue below.</li>
      </ol>

      <InfoBox type="warn">
        Always set the correct <strong>timezone</strong> for your venue. All booking times, slot
        generation, and cutoff calculations use this timezone. A wrong timezone will cause slots
        to appear at the wrong times in the widget.
      </InfoBox>
      <P>
        A time zone is a place, such as London or New York, so summer time is worked out for you. Booking emails and
        the Timeline&apos;s day use the venue&apos;s time zone too.
      </P>

      <H3>Hiding a venue from guests</H3>
      <P>
        Tap <strong>Change</strong> on the venue, then switch <strong>Open to guests</strong> off and save. It leaves your
        website, and guests can&apos;t book or order there until you switch it on again. It asks first. Bookings already made stay,
        and your team still works with the venue as before. The list says <strong>Hidden from guests</strong> beside it.
      </P>
      <InfoBox type="tip">
        No times on your booking widget? Check here first that the venue is open to guests.
      </InfoBox>

      <H3>What guests see at a full time</H3>
      <P>
        <strong>A time with no table left</strong>, in the venue&apos;s window, either leaves it out of the list of times or shows it as full.
      </P>
      <H3>Changing a venue&apos;s web address</H3>
      <P>
        <strong>Its part of web addresses</strong> is the short name in the venue&apos;s links, such as covent-garden. Change it and the
        old links stop working, so change them wherever you have printed or shared them.
      </P>

      <H3>Venue settings</H3>
      <P>
        Booking length, party sizes, how far ahead guests can book and deposits are set per venue on the{' '}
        <strong>Booking rules</strong> page, for the venue in the bar at the top.
      </P>
    </section>
  )
}
