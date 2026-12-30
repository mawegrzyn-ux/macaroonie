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

      <H3>A practice copy of a venue</H3>
      <P>
        Any venue can have a practice copy, for training staff and trying things out. An owner or admin makes it: on the <strong>Venues</strong> page,
        tap <strong>Practice</strong> on the venue, then <strong>Make a practice copy</strong>. The venue itself isn&apos;t changed.
      </P>
      <ol className="space-y-2 text-sm text-muted-foreground list-decimal list-inside ml-2 mb-4">
        <li>Tap <strong>Go to it</strong>, or pick it in the list of venues at the top of any page. Every page says <strong>Practice</strong> while you are there.</li>
        <li>Or go straight to its live restaurant: tap <strong>Live practice</strong> on the venue. It shows once the venue has a copy, to people who can open Live restaurant.</li>
        <li>In <strong>Live restaurant</strong>, switch on its tills, kiosks and kitchen screens in the picture, and tap <strong>Start them</strong> for customers and staff. Or link a real tablet to it in Store tech.</li>
        <li>Sign in to a till with your own PIN, or with the practice PIN. It is in the Practice window and in Live restaurant, and it is the same at every practice copy.</li>
        <li>To go back, pick a real venue at the top.</li>
      </ol>
      <ul className="space-y-2 text-sm text-muted-foreground list-disc list-inside ml-2 mb-4">
        <li><strong>Your figures stay clean.</strong> What is sold, booked, counted or cashed up there is only seen there. It is in no report, total or list of a real venue.</li>
        <li><strong>Your menus are the real ones.</strong> A price or a dish you change there changes at every venue. So do items, recipes and designs.</li>
        <li><strong>Your signage screens are there too</strong>, with what they show, their walls and their places in Live restaurant. None has a TV: link one to it only to practise. What you change on a board changes it for your real screens.</li>
        <li><strong>Your staff are there too</strong>, with their till roles and their own PINs. Nothing about their pay is copied.</li>
        <li><strong>Nothing leaves it.</strong> It sends no emails or notices, prints nothing and takes no real card payments. Its card machine is a test one.</li>
        <li><strong>No guest records, loyalty or gift vouchers.</strong> Those are your real guests&apos;, so its tills and kiosks don&apos;t use them.</li>
        <li>Everyone who has the venue has its copy. Someone limited to certain venues sees the copies of those only.</li>
        <li>Sales, stock and signage screens aren&apos;t copied. If the venue has no floor plan saved, the copy starts with a ready made one.</li>
      </ul>
      <P>
        <strong>Bring it up to date</strong> puts its tills, kitchen, tables, staff and floor plan back to what the real venue has now. What was sold there
        stays. <strong>Remove it</strong> takes it away with everything done there.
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
