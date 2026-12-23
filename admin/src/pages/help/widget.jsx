// src/pages/help/widget.jsx
// The Help page's "Booking Widget" section. Help.jsx gathers every file in this
// folder (except parts.jsx) and shows them by order, then id.
import { H2, H3, P } from './parts.jsx'

export const id = 'widget'
export const label = 'Booking Widget'
export const order = 280

// ── WIDGET ──────────────────────────────────────
export function Section() {
  return (
    <section id="widget" data-help="">
      <H2>Booking Widget</H2>
      <P>
        The booking widget is an embeddable piece of your website that lets guests book a table
        directly, without calling the restaurant. It enforces all your booking rules automatically.
      </P>

      <H3>Testing the widget</H3>
      <P>
        Before embedding on your website, use the built-in test page at{' '}
        <strong>Try the booking widget</strong> in the menu. This runs the full booking flow in your
        browser so you can confirm slots appear correctly and bookings land in the Timeline.
      </P>

      <H3>Guest booking flow</H3>
      <ol className="space-y-1.5 text-sm text-muted-foreground list-decimal list-inside ml-2 mb-4">
        <li><strong>Party size</strong> — guest enters the number of covers.</li>
        <li><strong>Date</strong> — guest picks a date from the calendar.</li>
        <li><strong>Time slot</strong> — available slots are shown based on your schedule and current bookings.</li>
        <li><strong>Guest details</strong> — name, email, phone (optional), and special notes.</li>
        <li><strong>Payment</strong> (if the venue takes a deposit): the guest pays by card, Apple Pay or Google Pay.</li>
        <li><strong>Confirmation</strong> — booking reference shown; confirmation email sent.</li>
      </ol>

      <H3>Times are the restaurant's own clock</H3>
      <P>
        The times the widget offers, and the time a guest picks, are your restaurant's own clock,
        set by the venue's <strong>timezone</strong> on the Venues page: a guest who picks 19:00 is
        booked for 19:00 at your restaurant, in summer and in winter, wherever the guest is. A
        website or app that books through the public booking address can send its time the same
        way, or with a time zone of its own, and either lands on the same slot. A date or time
        that doesn't exist, such as 30 February, is refused.
      </P>
      <P>
        The widget only books the times it lists. A website or app that sends a time of its own
        is refused when it isn't one of your booking times: a day you are closed, a time outside
        your sittings or between them (03:00, 19:07), or a day past how far ahead guests can
        book. A table or a set of joined tables it names must be one of this restaurant&apos;s,
        switched on, and seat the party, or the guest is told no tables are available for that
        time.
      </P>
      <P>
        If the time a guest picked was taken while they were typing their details, they see why
        under the button. <strong>&larr; Time</strong> then loads the times again, without the one
        that was just refused, so they pick from what is free now.
      </P>

      <H3>Hold timer</H3>
      <P>
        Once a guest selects a slot, it is temporarily reserved with a countdown timer (based on
        your hold time limit in Booking Rules, default 5 minutes). If the guest doesn't complete
        the booking within the countdown, the slot is released for others. This prevents guests
        from "parking" on a popular slot indefinitely.
      </P>

      <H3>Embedding on your website</H3>
      <P>
        Add the following script tag to your website, replacing <code className="bg-muted px-1 rounded text-xs">YOUR_VENUE_ID</code> with
        your venue's UUID (found on the Venues page):
      </P>
      <pre className="bg-gray-900 text-green-300 text-xs rounded-lg p-4 overflow-x-auto mb-4 leading-relaxed">
{`<script
  src="https://your-domain.com/widget/loader.js"
  data-venue-id="YOUR_VENUE_ID"
  defer
></script>
<div id="macaroonie-widget"></div>`}
      </pre>

      <H3>Customising the widget appearance</H3>
      <P>
        The widget reads CSS custom properties from your website for theming. Add these to
        your website's CSS to match your brand:
      </P>
      <pre className="bg-gray-900 text-green-300 text-xs rounded-lg p-4 overflow-x-auto mb-4 leading-relaxed">
{`:root {
  --booking-accent: #d97706;     /* Button and highlight colour */
  --booking-radius: 8px;         /* Border radius */
  --booking-font: 'Your Font';   /* Font family */
}`}
      </pre>

      <H3>Your name on other websites and apps</H3>
      <P>
        Websites and apps that book with you through the public booking address (a widget
        embedded on another site, or an AI assistant that looks you up by your website address)
        are given your brand name: <strong>Brand &amp; theme</strong> &gt; Brand identity &gt;{' '}
        <strong>Brand name</strong>, or your account name when it is left empty. For a venue whose
        location has its own look and its own Site name, they are given that name instead. A name
        change reaches them at once, without Publish.
      </P>
    </section>
  )
}
