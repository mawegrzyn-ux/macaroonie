// src/pages/docs/email-system.jsx
// The Docs page's "Email System" section: guest emails (the designer's block
// model, the rich text sanitiser, the MJML pipeline, the kinds registry, the
// routes and tables) and the sending they share with every other email
// (providers, sealed keys, monitoring). Docs.jsx gathers every file in this
// folder (except parts.jsx) and shows them by order, then id.
import { H2, H3, P, Mono, DataTable } from './parts.jsx'

export const id = 'email-system'
export const label = 'Email System'
export const order = 100

// ── EMAIL SYSTEM ────────────────────────────
export function Section() {
  return (
    <section id="email-system" data-doc="">
      <H2>Email System</H2>
      <P>
        Every email a guest gets is a <strong>kind</strong> with a <strong>design</strong>: blocks, never
        HTML. The design is drawn as MJML markup by a pure function in <Mono>shared/</Mono> and compiled
        to HTML on the server by one function, so the designer&apos;s preview, a test send and a sent
        email take the same path. Sending goes through <Mono>sendEmail()</Mono> with five providers
        and per-venue settings. Booking emails (confirmation, reminder, modification, cancellation)
        flow through one BullMQ queue. The module is <Mono>email_templates</Mono>, labelled Guest
        emails (Emails PR 1, migration 347, 12 Dec 2026).
      </P>

      <H3>The pipeline</H3>
      <DataTable
        head={['Step', 'Where', 'What']}
        rows={[
          ['Kind', 'shared/emails/<area>.js, gathered by shared/emails/files.js and index.js', "One email a guest gets: id ('booking.confirmation'), label, venue (false: one design for the group), fields, subject_fields, recommends, details ('required' or 'optional'), detail_options, builtIn { subject, preheader, design }, sample { fields, details }, and the pure fieldsFor() / detailsFor() its sender calls."],
          ['Design', 'shared/emailDesign.js', '{ v: 1, blocks } with normaliseDesign() / normaliseLook(), designProblems() / lookProblems(), the fields (COMMON_FIELDS, VENUE_FIELDS, kindFields()), LIMITS and defaultLook().'],
          ['Rich text', 'shared/emailRichText.js', "TipTap JSON in a text or footer block's data.doc. cleanRichText() rebuilds it from the allow-list; richTextHtml() and richTextPlain() write it; esc() is the one escape."],
          ['Markup', 'shared/emailMjml.js', 'designToMjml({ kind, design, subject, preheader, look, brand, fields, details, scheme }) -> { mjml, text, subject, preheader, problems }. Pure: imports nothing but shared/.'],
          ['Compile', 'api/src/services/guestEmails.js', "compileEmail(mjml, { strict }) -> { html, bytes, errors }: the codebase's only MJML call (mjml 5.4.1, loaded lazily on the first compile in a process)."],
          ['Send', 'the kind\'s sender, in its own area (The kinds, below)', 'buildGuestEmail() inside the tenant transaction, renderGuestEmail() after it, then sendEmail() with html and text.'],
        ]}
      />
      <P>
        A new guest email is a kind in its area&apos;s file, with fields its sender fills: never HTML
        written in a sender. A kind needs no migration (the <Mono>email_templates.kind</Mono> CHECK is
        the id&apos;s shape, <Mono>{'^[a-z]+\\.[a-z_]+$'}</Mono>) and no module (Guest emails gates every
        kind). A new area&apos;s file is added once to <Mono>shared/emails/files.js</Mono>, in the order
        its group shows in the designer&apos;s Email picker; <Mono>shared/test/emails-registry.test.mjs</Mono>{' '}
        fails when a file in the folder is left out. No area claims <Mono>files.js</Mono> or{' '}
        <Mono>index.js</Mono> (rule 31).
      </P>

      <H3>The kinds</H3>
      <P>
        Every guest email is a kind (Emails PR 1 for the bookings, PRs 2 to 6 for the rest, 12 to
        16 Dec 2026): no guest email is written as HTML in a sender any more. Each kinds file and its
        sender belong to its area. Per venue: a location can have its own design, else the
        group&apos;s, else the built-in. Group-only: one design for every location, sent with the
        settings <Mono>mailVenue()</Mono> picks.
      </P>
      <DataTable
        head={['Kinds file (group)', 'Kinds', 'Sender', 'Logged']}
        rows={[
          ['shared/emails/bookings.js (Table bookings)', 'booking.confirmation, .reminder, .modification, .cancellation; per venue', 'processEmailJob(), api/src/jobs/emailWorker.js (bookings)', "email_log, the job type (confirmation ...)"],
          ['shared/emails/ordering.js (Online orders)', 'order.confirmation, .ready, .cancelled; per venue', 'processOrderEmailJob(), api/src/jobs/orderEmailWorker.js (ordering)', "email_log, the job type (order_confirmation, order_ready, order_cancelled), with order_id"],
          ['shared/emails/vouchers.js (Gift vouchers)', 'voucher.gift, voucher.own, voucher.receipt; group-only, subjects {brand} only', 'sendDueEmails(), api/src/services/voucherEmails.js (vouchers)', 'voucher_emails rows, not email_log'],
          ['shared/emails/loyalty.js (Loyalty)', 'loyalty.code; group-only, the code in the subject', 'requestSignInCode(), api/src/services/loyaltySvc.js (loyalty)', 'not logged'],
          ['shared/emails/kiosk.js (Kiosk)', 'kiosk.receipt; per venue', 'kioskReceipt() and sendWaitingReceipts(), api/src/services/receiptSvc.js (kiosk)', 'pos_receipts (the address is not kept), not email_log'],
          ['shared/emails/pepper.js (Pepper)', 'pepper.booking_code; per venue, the code in the details only (never a field, so never in a subject)', 'sendCodeEmail(), api/src/ai/codes.js (pepper), for request_booking_code', "email_log, 'ai_access_code', with booking_id"],
        ]}
      />

      <H3>The block model</H3>
      <DataTable
        head={['Block (type)', 'Data', 'Where it can go']}
        rows={[
          ['Section (columns)', 'columns: one or two, each { id, blocks }; background (a colour token, #rrggbb or none), padding', 'Design and look; columns hold heading, text, image, button, divider, spacer, logo'],
          ['Heading', 'text (one line with {fields}), size 26 / 20 / 16, align, colour (a token or #rrggbb)', 'Anywhere'],
          ['Text', 'doc (rich text), size 15 / 13, align, colour (text or muted)', 'Anywhere'],
          ['Picture (image)', 'src (the tenant\'s upload or https; PNG, JPEG or GIF), alt, width (full or 40 to 600), link, align', 'Anywhere'],
          ['Button', 'label, link (a link field or a typed address), style (filled or outline), colour, align, full_width', 'Anywhere'],
          ['Divider', 'colour, thickness, space', 'Anywhere'],
          ['Space (spacer)', 'height 8 / 16 / 24 / 32 / 48', 'Anywhere'],
          ['Details', "heading, options (the kind's detail_options toggles); the rows come from the sender's detailsFor()", 'The design only, outside sections; one, and required where the kind says'],
          ['Logo', 'size 120 / 160 / 200, align, src (empty: the brand\'s logo), link_to_site; the brand name when there is no PNG, JPEG or GIF logo', 'Anywhere'],
          ['Footer', 'doc (rich text), legal (the legal lines under it), privacy_link, align', 'Design (outside sections) and look'],
        ]}
      />
      <P>
        Colours are tokens (<Mono>primary</Mono>, <Mono>accent</Mono>, <Mono>text</Mono>,{' '}
        <Mono>muted</Mono>, <Mono>border</Mono>, <Mono>card</Mono>, <Mono>outer</Mono>) read from the
        brand (the location&apos;s Brand &amp; theme, else the group&apos;s, through{' '}
        <Mono>brandColours()</Mono>), or a hex. Padding is none / small / medium / large (0, 12, 24,
        36). Limits (<Mono>LIMITS</Mono>): 40 blocks in a design counting the ones in sections, 12 in
        each of the look&apos;s header and footer, a heading 200 characters, a text 2,000 characters
        and 200 nodes, a button 60, a picture&apos;s words 200, the subject 200, the inbox line
        (preheader) 150, a design 64 KB. The look is <Mono>{'{ v: 1, header, footer }'}</Mono>, one per
        tenant, drawn round every kind&apos;s design; no row is the built-in look (<Mono>defaultLook()</Mono>:
        the logo, and a footer with the location&apos;s details and the legal lines).
      </P>

      <H3>Fields</H3>
      <P>
        A field is <Mono>{'{ key, label, type, example, group, maybe_empty }'}</Mono>, type{' '}
        <Mono>text</Mono>, <Mono>multiline</Mono> or <Mono>link</Mono>. In a heading, a button&apos;s words
        or the subject it is written <Mono>{'{key}'}</Mono> (a brace on its own is{' '}
        <Mono>{'{{'}</Mono> or <Mono>{'}}'}</Mono>); in rich text it is a <Mono>field</Mono> node, put in
        with Insert field or by typing the key in braces. A link field goes only on a button or a link
        (<Mono>{'{manage_link}'}</Mono>), never in the words. Every kind has the common fields{' '}
        (<Mono>COMMON_FIELDS</Mono>: <Mono>{'{brand}'}</Mono>, <Mono>{'{legal_name}'}</Mono>,{' '}
        <Mono>{'{year}'}</Mono>, <Mono>{'{site_link}'}</Mono>, <Mono>{'{privacy_link}'}</Mono>, filled from
        the brand by <Mono>commonValues()</Mono>); a venue kind also has <Mono>VENUE_FIELDS</Mono>{' '}
        (<Mono>{'{venue_name}'}</Mono>, <Mono>{'{venue_address}'}</Mono>, <Mono>{'{venue_phone}'}</Mono>,{' '}
        <Mono>{'{venue_email}'}</Mono>). A paragraph, heading, list item or block holding an empty{' '}
        <Mono>maybe_empty</Mono> field is left out of the HTML and the text (H13). Values are filled
        after the tree is cleaned, so a value is always printed as typed (E1). A key is{' '}
        <Mono>FIELD_KEY</Mono> (<Mono>shared/emailRichText.js</Mono>, with <Mono>LINK_FIELD</Mono> and the
        editor&apos;s <Mono>TYPED_FIELD</Mono> made from the same rule); definitions are kept in a map with
        no prototype (<Mono>fieldMap()</Mono>) and read with <Mono>fieldOf()</Mono>, so{' '}
        <Mono>{'{constructor}'}</Mono> or <Mono>{'{__proto__}'}</Mono> is no field of any kind.
      </P>

      <H3>Rich text and its sanitiser</H3>
      <P>
        A text or footer block keeps TipTap&apos;s JSON, never HTML; nothing parses HTML.{' '}
        <Mono>cleanRichText(doc, {'{ maxChars, maxNodes }'})</Mono> rebuilds the tree from the
        allow-list (<Mono>RICH_TEXT</Mono>): nodes doc, paragraph, heading (levels 2 and 3), text,
        hardBreak, bulletList, orderedList, listItem and field; marks bold, italic, underline and link.
        Any other node or mark is dropped with its content, attributes are made anew (a link&apos;s
        href is a link field or a <Mono>typedLink()</Mono> address, else the words keep no link), empty
        text nodes are dropped and a nested list is lifted a level. It is the one sanitiser:{' '}
        <Mono>normaliseDesign()</Mono> calls it at save and at render, and the admin&apos;s editor calls
        the same. <Mono>richTextHtml()</Mono> writes only p, h2, h3, strong, em, u, a, ul, ol, li and
        br, each block element with its inline font, colour and line height; every text and attribute
        value goes through <Mono>esc()</Mono> (E2).
      </P>

      <H3>MJML and the HTML rules</H3>
      <P>
        <Mono>designToMjml()</Mono> normalises the design and look, then draws them on a 600 px body
        (Arial, Helvetica, sans-serif): the inbox line in <Mono>mj-preview</Mono> padded so the
        body&apos;s first words stay out of it, a section per block, buttons as MJML buttons
        (bulletproof in Outlook), pictures with width, height and alt, links absolute, Apple&apos;s
        data detectors held to the text&apos;s look, and the plain text from the same tree (sections
        read left column first, buttons as words and their address). <Mono>scheme</Mono> is{' '}
        <Mono>auto</Mono> for every send (dark rules inside <Mono>prefers-color-scheme: dark</Mono>, the
        outer frame included), <Mono>light</Mono> or <Mono>dark</Mono> for the preview (the dark rules
        unconditional; a colour that would be unreadable on the dark card gets a variant). The subject
        and inbox line come back as plain text (E4) and are escaped where MJML writes them verbatim.
      </P>
      <P>
        <Mono>renderGuestEmail(email, {'{ scheme, strict }'})</Mono> returns{' '}
        <Mono>{'{ subject, preheader, html, text, problems, bytes, errors }'}</Mono>. Strict (the preview,
        a test send, the tests): an MJML validation error is the generator&apos;s bug and fails the
        request. Soft (every sender): a markup slip is logged with the kind and the tenant and the email
        still goes. HTML over <Mono>CLIP_WARN_BYTES</Mono> (90 KB) gets a warning: Gmail clips an email
        at 102 KB (H14). MJML compiles only in <Mono>compileEmail()</Mono>; never call it from a sender,
        a route or the admin.
      </P>

      <H3>Which design is used</H3>
      <P>
        <Mono>designFor(tx, tenantId, venueId, kindId)</Mono>: the location&apos;s own row, else the
        group&apos;s (<Mono>venue_id</Mono> NULL), else the kind&apos;s built-in; it returns{' '}
        <Mono>source</Mono> (<Mono>venue</Mono>, <Mono>tenant</Mono> or <Mono>built_in</Mono>). A
        group-only kind reads the group&apos;s row only. <Mono>lookFor(tx, tenantId)</Mono> is the
        tenant&apos;s look or null. <Mono>emailContext(tx, tenantId, venueId)</Mono> is the brand an
        email is drawn with: name, legal name, the logo as an absolute address, colours, the legal
        lines, the site&apos;s origin, the privacy link and the year. <Mono>buildGuestEmail()</Mono> reads
        all of it inside the sender&apos;s transaction and does no MJML: the first compile in a process
        loads MJML (about 0.25 to 0.5 s) and must not hold a pooled connection.
      </P>

      <H3>Tables</H3>
      <DataTable
        head={['Table', 'Columns', 'Notes']}
        rows={[
          ['email_templates', 'id, tenant_id, venue_id (NULL: the group), kind, subject, preheader, design jsonb, updated_by, created_at, updated_at', "One row per group or location and kind: unique (tenant_id, venue_id, kind) NULLS NOT DISTINCT. kind CHECK '^[a-z]+\\.[a-z_]+$'. design is stored as the server cleaned it. Migration 347 deleted the old HTML rows and dropped body_html and is_active; type was renamed kind. Forced RLS (migration 176)."],
          ['email_look', 'tenant_id (primary key), look jsonb, updated_by, updated_at', 'The look round every kind. No row: the built-in look. Forced RLS (migration 347).'],
          ['email_log', 'template_type, recipient, subject, provider, provider_id, status, error', "A booking email logs its job type (confirmation ...), an order email its job type (order_confirmation ...) with order_id, Pepper's booking code 'ai_access_code' with booking_id; voucher, loyalty and kiosk emails are not logged here (The kinds). A designer test logs '<kind>_test', the Widget test page '<type>_test', both with booking_id NULL."],
        ]}
      />

      <H3>Routes</H3>
      <P>
        Under <Mono>/api/email-templates</Mono> (<Mono>api/src/routes/emailTemplates.js</Mono>). Reads
        need Guest emails at View, changes Manage. Every draft gets the same checks before it is
        previewed, saved or sent as a test: a registered kind, no venue for a group-only kind, the venue
        the tenant&apos;s (else 404), then <Mono>designProblems()</Mono> and, for a draft look,{' '}
        <Mono>lookProblems()</Mono>. An error is a 422{' '}
        <Mono>{'{ error, problems: [{ level, code, message, where, block }] }'}</Mono>, which the designer
        shows beside the block, the subject or the inbox line.
      </P>
      <DataTable
        head={['Method', 'Path', 'Purpose']}
        rows={[
          ['GET',    '/context?venue_id=',                            'What the designer draws with: the brand (the location, else the group), the look, and the group\'s and that location\'s design rows.'],
          ['POST',   '/preview',                                      'A draft (kind, venue_id, subject, preheader, design, look?, scheme light | dark) drawn with the kind\'s sample and the real brand: { subject, preheader, html, text, problems, bytes }. Writes nothing.'],
          ['PUT',    '/designs',                                      'A kind\'s whole design, subject and inbox line for a location or the group (rule 13). updated_by is the user.'],
          ['DELETE', '/designs/:designId',                            'Reset: the location falls back to the group\'s design, the group to the built-in.'],
          ['PUT',    '/look',                                         'The tenant\'s look (header and footer).'],
          ['DELETE', '/look',                                         'Back to the built-in look.'],
          ['POST',   '/test',                                         'Sends what is on screen, saved or not, with the sample fields, subject "[TEST] ...", through the location\'s sender (a group-only kind or All locations: mailVenue()). 20 an hour per tenant, counted from email_log: under pg_advisory_xact_lock(hashtext(\'email-test:\' || tenant)) the count is read and the test\'s row written queued in one transaction (its place in the count), then marked sent or failed after the send, so tests sent at once can\'t all read the same count.'],
          ['POST',   '/send-test',                                    'The Widget test page: a booking email\'s saved design with sample fields through the venue\'s sender. Body { venue_id, type, to }.'],
          ['GET',    '/log?venue_id=&limit=',                         'The Sent emails tab.'],
          ['GET',    '/settings/:venueId',                            'Read a venue\'s email settings (keys hidden).'],
          ['POST',   '/settings/:venueId',                            'Upsert a venue\'s email settings (PATCH is the same).'],
          ['GET',    '/api/email-monitoring/summary?venue_id&days',   'One-shot: SendGrid stats + suppression lists + local log totals.'],
          ['GET',    '/api/email-monitoring/suppressions/:type',      'Bounces / blocks / spam_reports / invalid_emails.'],
          ['DELETE', '/api/email-monitoring/suppressions/:type/:email', 'Owner-only: clear a suppression so retries can flow.'],
        ]}
      />
      <P>
        <Mono>mailVenue(tx, tenantId, venueId)</Mono> picks whose settings send an email that isn&apos;t
        one location&apos;s: the venues with a settings row first, among them the given venue, then the
        booking widget&apos;s, then the oldest. <Mono>mailFrom(settings, venueName)</Mono> is the provider,
        credentials, sender and reply-to: the settings&apos;, else the platform&apos;s.
      </P>

      <H3>The admin</H3>
      <P>
        <Mono>admin/src/pages/EmailTemplates.jsx</Mono> (lazy, its own chunk) has the Designs, Settings
        and Sent emails tabs; <Mono>?kind=</Mono> and <Mono>?venue=</Mono> open an email. The designer is{' '}
        <Mono>admin/src/components/emails/</Mono>: <Mono>EmailDesigner</Mono> (the picker, the Make
        one for this location and Reset buttons, Save, the leave question), <Mono>BlockList</Mono>{' '}
        (@dnd-kit, into and out of a section&apos;s columns), <Mono>BlockInspector</Mono>,{' '}
        <Mono>RichText</Mono> (TipTap 2, the field chip, the inline link row),{' '}
        <Mono>FieldPicker</Mono>, <Mono>LookEditor</Mono> and <Mono>EmailPreview</Mono> (the server&apos;s
        HTML in an iframe sandboxed without scripts or popups: desktop, phone, light, dark, plain text).
        The preview asks the server a moment after each change; nothing is drawn in the browser.
      </P>

      <H3>Providers</H3>
      <DataTable
        head={['Provider', 'When to use', 'Config fields used']}
        rows={[
          ['sendgrid', 'Default. Free 100/day for trial. Provides Email Activity API for monitoring.', 'provider_api_key (or SENDGRID_API_KEY env)'],
          ['postmark', 'Recommended for transactional. Strong deliverability, $15/10k. Click tracking via shared click.pstmrk.it (no custom tracking domains supported by Postmark).', 'provider_api_key (Server Token), provider_domain (message stream, defaults to "outbound")'],
          ['mailgun',  'High-volume option. EU/US regions are different endpoints — use the dropdown.', 'provider_api_key, provider_domain (sending domain), provider_region (us|eu)'],
          ['ses',      'Cheapest at scale. AWS Lightsail account already in place. Production access required.', 'provider_api_key (access key id), provider_secret (secret access key; it was kept in provider_domain until migration 179), provider_region'],
          ['smtp',     'Fallback / self-hosted.', 'smtp_host, smtp_port, smtp_user, smtp_pass, smtp_secure'],
        ]}
      />
      <P>
        <Mono>sendEmail()</Mono> (<Mono>emailSvc.js</Mono>) takes an optional <Mono>text</Mono>: guest
        emails send one, as each provider&apos;s plain-text part (SendGrid&apos;s text/plain content
        first, Postmark&apos;s TextBody, Mailgun&apos;s text, SES&apos;s Body.Text or a
        multipart/alternative in the raw message from <Mono>buildMime()</Mono>, nodemailer&apos;s text).
        A call without it (reports, supplier orders) sends HTML only.
      </P>
      <P>
        provider_api_key, provider_secret and smtp_pass are stored sealed (migration 179, see Stored keys)
        and never sent back: <Mono>GET .../settings/:venueId</Mono> returns them as null with{' '}
        <Mono>*_hint</Mono> (last four) for Manage, nothing for View (<Mono>secrets_hidden</Mono>). On
        save a string replaces the key, null removes it, empty or left out keeps it.{' '}
        <Mono>emailCredentials()</Mono> in <Mono>emailSvc.js</Mono> is the one place they are
        unsealed (booking, order and purchase order emails, the test sends).
      </P>
      <P>
        The <Mono>provider_domain</Mono> column is overloaded across providers (Mailgun
        sending domain, Postmark message stream name, SES secret access key). The UI
        gates input fields by provider so users never see the overloading.
      </P>

      <H3>Who gets a booking email</H3>
      <P>
        <Mono>processEmailJob()</Mono> (<Mono>jobs/emailWorker.js</Mono>) renders the kind{' '}
        <Mono>{"'booking.' + type"}</Mono> and sends to <Mono>bookings.guest_email</Mono> only, read when
        the job runs: never the job&apos;s <Mono>guestEmail</Mono> (the enqueuers still send it, unused)
        and never the linked customer&apos;s email. NULL (a staff booking with no email, a walk-in, or
        an email staff took off later; nullable since migration 344) returns{' '}
        <Mono>skipped / no_email</Mono> with no send and no <Mono>email_log</Mono> row, for every type.
        So an email added later gets the reminder still queued, and one taken off stops it. A closed
        booking (status in <Mono>CLOSED</Mono> from <Mono>guestBookingSvc.js</Mono>: cancelled, no-show,
        checked out) gets no email but its cancellation: any other job (the reminder queued when it was
        made, a late confirmation) returns <Mono>skipped / booking_closed</Mono>, judged by the status
        when the job runs, so a booking set back to confirmed is still reminded. A reminder is also
        skipped when <Mono>reminder_sent_at</Mono> is set. Staff changes send the modification email
        only when the editor&apos;s tick is on (<Mono>notify</Mono>), and a new email can get the
        confirmation (<Mono>send_confirmation</Mono>): Bookings on the phone, Emails on staff changes.
      </P>
      <P>
        The fields come from <Mono>fieldsFor()</Mono> in <Mono>shared/emails/bookings.js</Mono>: the
        booking row first (<Mono>guest_name</Mono>, <Mono>guest_email</Mono>, <Mono>guest_phone</Mono>,
        then the customer&apos;s), <Mono>booking_date</Mono>, <Mono>booking_time</Mono> and{' '}
        <Mono>booking_end_time</Mono> in the venue&apos;s zone (<Mono>venue.timezone</Mono>; UTC when
        missing or unknown) whatever zone the server runs in, and the location fields from the
        venue&apos;s website details only (never the sender&apos;s settings in their place).{' '}
        <Mono>detailsFor()</Mono> makes the Details block&apos;s rows. The worker reads and builds inside{' '}
        <Mono>withTenant()</Mono>, renders after it (soft), and sends HTML and text. The preview and
        the test sends use the kind&apos;s sample, not a booking.
      </P>

      <H3>Reminders follow the start (BK2, 11 Dec 2026)</H3>
      <P>
        <Mono>scheduleReminder(tenantId, booking)</Mono> (<Mono>services/holdBooking.js</Mono>) queues one
        delayed job per booking and start: its id is{' '}
        <Mono>reminderJobId(bookingId, startsAt)</Mono>,{' '}
        <Mono>{"'reminder-' + id + '-' + epoch seconds of the start"}</Mono>, and its data carries{' '}
        <Mono>startsAt</Mono> (ISO). A booking whose start has already begun gets none (staff can book a
        time that has started). Every change of <Mono>starts_at</Mono> (the staff routes, Pepper and the
        guest manage page through <Mono>rescheduleBooking()</Mono>) sets{' '}
        <Mono>reminder_sent_at = NULL</Mono> in its UPDATE and calls{' '}
        <Mono>rescheduleReminder(tenantId, before, after)</Mono> after the commit: the old start&apos;s
        job is removed (best effort, never awaited in the request) and a new one queued when the new
        reminder moment is still ahead; a moment already passed queues none. The worker skips a reminder
        whose <Mono>startsAt</Mono> is not the booking&apos;s start (or is missing) as{' '}
        <Mono>skipped / moved</Mono>, so a job left behind sends nothing, and it sets{' '}
        <Mono>reminder_sent_at</Mono> only{' '}
        <Mono>WHERE starts_at = startsAt</Mono>, so a reminder racing a move doesn&apos;t mark the new
        start as reminded.
      </P>

      <H3>Monitoring (SendGrid only)</H3>
      <P>
        <Mono>src/services/sendgridSvc.js</Mono> wraps the SendGrid Web API:
        <Mono> getStats</Mono> (daily breakdown), <Mono>getSuppressions</Mono>,
        <Mono> removeSuppression</Mono>, <Mono>pingApiKey</Mono>. <Mono>/email-monitoring</Mono>
        admin page combines the SendGrid data with the local <Mono>email_log</Mono> table
        for a complete &ldquo;what went out / what&apos;s in&rdquo; view. Other providers
        show a graceful banner; local log still works.
      </P>

      <H3>Guest manage page</H3>
      <P>
        SSR page at <Mono>/manage/{`{token}`}</Mono> via <Mono>src/routes/manageBooking.js</Mono>
        + Eta template. Guest authenticates via the <Mono>manage_token</Mono> UUID
        in the <Mono>{'{manage_link}'}</Mono> field (<Mono>guestManageOrigin()</Mono>, now in{' '}
        <Mono>guestEmails.js</Mono> and re-exported by the worker). Allows modify date/time/covers OR
        cancel, gated by the venue&apos;s <Mono>allow_guest_modify</Mono> /
        <Mono> allow_guest_cancel</Mono> flags.
      </P>

      <H3>Names guests see</H3>
      <P>
        The booking pages name the group by the names rule (<Mono>shared/businessNames.js</Mono>; see
        Business names), read through <Mono>loadBusinessNames(tx, tenantId, {'{ venueId }'})</Mono>{' '}
        (<Mono>services/businessNamesSvc.js</Mono>) inside <Mono>withTenant()</Mono> for the tenant the token,
        slug or venue found. Read live: a change doesn&apos;t wait for Publish. There is no group Site name to read (business names
        pull request 12 dropped <Mono>tenant_site.site_name</Mono>, migration 338), and{' '}
        <Mono>loadBookingByToken()</Mono> / <Mono>loadBookingById()</Mono> carry no group name. A guest
        email names the group through <Mono>{'{brand}'}</Mono> and <Mono>{'{legal_name}'}</Mono>, read
        by <Mono>emailContext()</Mono> through the same rule.
      </P>
      <DataTable
        head={['Where', 'Name']}
        rows={[
          ['Manage page (renderManage())', "siteName = website.name for the booking's venue: its own Site name while it uses its own look, else the Brand name, else the Account name. The h1 (the venue's name only if the group has no name at all), the venue under it, and the tab \"Your booking at <venue> – <siteName>\" (the name left out when it equals the venue's). Escaped by Eta."],
          ['GET /widget-api/venues/lookup?slug=', "site_name = website.name with no venue: the whole site's name (Brand name, else Account name); the slug only for a group with no name at all. Described in /widget-api/openapi.json."],
          ['GET /widget-api/venues/:id', "site_name = website.name for that venue, in the same transaction as its rules; the venue's name only for a group with no name at all."],
        ]}
      />
    </section>
  )
}
