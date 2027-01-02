// src/pages/help/mobile-app.jsx
// The Help page's "Mobile App" section. Help.jsx gathers every file in this
// folder (except parts.jsx) and shows them by order, then id.
import { H2, H3, P, InfoBox } from './parts.jsx'

export const id = 'mobile-app'
export const label = 'Mobile App'
export const order = 240

// ── MOBILE APP ──────────────────────────────
export function Section() {
  return (
    <section id="mobile-app" data-help="">
      <H2>Mobile App</H2>
      <P>
        Visit <strong>ops.macaroonie.com</strong> on a phone (signed in with your usual
        account) for a phone-sized version of the app, starting with the H&amp;S Dashboard.
        It's the same data and the same Tick all/log actions as the desktop page — just
        laid out in a single column for a phone screen instead of a resizable grid.
      </P>
      <H3>Installing it as an app</H3>
      <P>
        On <strong>ops.macaroonie.com</strong>, use your browser's <strong>Add to Home
        Screen</strong> (Safari: Share → Add to Home Screen; Android Chrome: menu → Add to
        Home screen or the install banner). It installs under its own name, <strong>
        Macaroonie Office</strong>, with its own icon — separate from the main desktop app if
        you also have that installed — and opens straight into the mobile section, full
        screen, no browser address bar. Because it has its own address, Android installs it as
        a separate app too. The first time you open it you sign in again (and pick your
        restaurant, if you have more than one). If you installed it earlier from
        macaroonie.com/mobile, remove that icon and add it again from ops.macaroonie.com.
      </P>
      <P>
        The top bar shows the restaurant you&apos;re working in next to the page&apos;s title
        (<strong>Office</strong> on the home screen).
      </P>
      <H3>The three-dot menu</H3>
      <P>
        The three dots at the right of the top bar open the menu. It says who is signed in, then:
      </P>
      <ul className="list-disc pl-6 space-y-1 text-sm">
        <li><strong>On a shared device</strong>: which device it is, and who said who they are (with a till PIN
          or an office PIN) with <strong>Lock</strong> and <strong>Switch person</strong>; when nobody has,{' '}
          <strong>Who is this?</strong>. An amber dot on the three dots means nobody has said who they are yet.</li>
        <li><strong>This device</strong>: your office PIN, sharing this phone or tablet, or stopping it.</li>
        <li><strong>Switch location</strong> (when your account is connected to more than one): the page you
          were on opens again there. The phone app keeps it until you switch again; the office and the phone
          app each remember their own choice.</li>
        <li><strong>Notices</strong>: notices for tasks due and late (below).</li>
        <li><strong>Privacy policy</strong>: what Macaroonie keeps about you and why, on macaroonie.com (in the Macaroonie
          Office app it opens in the phone&apos;s browser).</li>
        <li><strong>Delete your account</strong>: how to have your Macaroonie account deleted (ask an owner to delete
          it on the office&apos;s Logins page, or email Macaroonie from the address you sign in with) and what is deleted
          and what is kept, on macaroonie.com/delete-account, in the phone&apos;s browser the same way.</li>
        <li><strong>Sign out</strong>.</li>
      </ul>
      <H3>Notices for tasks due and late</H3>
      <P>
        <strong>Notices</strong> in the three-dot menu (and Settings → Notices in the office) turns on notices for the
        phone or computer you are using: <strong>Turn on notices here</strong>, then allow them when the
        browser asks. You get a notice when one of today&apos;s tasks is <strong>due soon</strong> (half an
        hour before a task with a time, like a fridge check) and when it goes <strong>late</strong> (a check
        missed, yesterday&apos;s cash-up not done), each once, and only for tasks you can do. A task still late
        two hours on (by its time, or two hours after it first went late) is also sent to the venue&apos;s
        managers: people who manage that area, if they have late notices on. A snoozed or skipped task sends
        nothing. Choose which
        venues and areas, switch due soon or late off, and set quiet hours (venue time) when nothing is
        sent; then <strong>Save</strong>. <strong>Send a test</strong> checks it works, and Your devices lists
        where notices go. Reminders you set yourself come here too, in quiet hours as well (Home, Your reminders), but never
        to a shared device. Signing out turns notices off on that phone or computer until you sign in there again (a shared device
        keeps its own).
        Tapping a notice opens the Today page. On an iPhone, add the app to the home screen
        first: Safari only shows notices for an app on the home screen.
      </P>
      <H3>The Macaroonie Office app</H3>
      <P>
        <strong>Macaroonie Office</strong> is the phone app for Android, installed from Google Play (internal
        testing first: the owner invites the people who try it), and ready to be built for the iPhone
        (that needs the owner&apos;s Apple developer account, so it isn&apos;t in the App Store yet). It
        shows the same phone pages, signs you in through the phone&apos;s browser (Google sign-in works),
        and adds what a web page can&apos;t do well: notices that always arrive, Pepper listening through the
        phone&apos;s own speech recognition, and a barcode scanner (the <strong>Scan</strong> button in a
        supplier order&apos;s Add an item). Turn notices on in its Notices page as above. Only Macaroonie&apos;s
        own pages open inside the app: a link to anywhere else, even one made to look like a Macaroonie address,
        opens in the phone&apos;s browser, which never gets your sign-in from the app. It is a different
        app from Macaroonie Player, the app on tills, kitchen screens, kiosks and signage screens. Uninstalling the app
        doesn&apos;t delete your account: <strong>Delete your account</strong> in the three-dot menu (or
        macaroonie.com/delete-account in any browser) says how, without the app.
      </P>
      <P>
        The app keeps you signed in. If it opens with no signal (or the sign-in service can&apos;t be
        reached) it says <strong>Couldn&apos;t check your sign-in just now</strong> with{' '}
        <strong>Try again</strong>: you are still signed in, so tap Try again once you have signal. It
        signs you out only when your sign-in has really come to an end (it wasn&apos;t used for a long while,
        it reached its time limit, or it was ended in Auth0, the sign-in service). Then the page you are on
        asks the app to sign you in again; once you&apos;re back the page is as you left it, so if you were
        saving, press Save again. This needs the app from 13 Dec 2026 or later: update it from Google Play,
        then sign in once more.
      </P>
      <P>
        The home screen and Today have a <strong>Capture</strong> button (a photo, a picture from the phone, a
        voice note or a line kept for For review: see the AI assistant section). In the Android app,{' '}
        <strong>Share</strong> a picture from your gallery to <strong>Macaroonie Office</strong> and it opens in
        Capture on the home screen. <strong>This device</strong> in the three-dot menu is where
        you set your own <strong>office PIN</strong> and where an owner or admin marks a phone or tablet as{' '}
        <strong>shared</strong> (see Shared devices and PINs).
      </P>
      <H3>Ask Pepper and Capture on your home screen</H3>
      <P>
        The Android app has two widgets. Hold your finger on an empty part of the phone&apos;s home screen, tap{' '}
        <strong>Widgets</strong>, find <strong>Macaroonie Office</strong> and drag one to where you want it:
      </P>
      <ul className="list-disc pl-6 space-y-1 text-sm">
        <li><strong>Ask Pepper</strong>: tap the box and Pepper opens ready to type; tap the microphone and Pepper
          opens listening. Your words land in the message box: read them, then tap Send.</li>
        <li><strong>Capture</strong>: <strong>Photo</strong> opens the camera and <strong>From phone</strong> your
          pictures, and the one you take or pick opens in Capture. <strong>Voice note</strong> opens Capture
          listening, and <strong>Type</strong> opens it ready for a line. Then <strong>Keep for review</strong> or{' '}
          <strong>Ask Pepper now</strong>, as always.</li>
      </ul>
      <P>
        A tap on a widget never sends or keeps anything by itself, and the widgets show nothing about your business.
        If you aren&apos;t signed in, sign in first and what you tapped opens after. If the keyboard doesn&apos;t come
        up by itself, tap the box once. Both need Pepper in your role. They come with version 1.1.0 of the app: update
        it from Google Play. They aren&apos;t on the iPhone yet.
      </P>
      <P>
        Downloads in the app open the phone&apos;s share menu, where you save the file to the phone or Drive,
        or send it: an export of a Pepper chat, a table&apos;s or chart&apos;s CSV, PNG or SVG, a slide deck,
        the order form&apos;s quick order CSV, the rota as a picture, menu margins and scenarios as CSV, the
        Deliveroo file, the bookings list, and the files other pages download from Macaroonie (price lists,
        reports, voucher files). This needs a copy of the app from after 23 Dec 2026: update it from Google
        Play. On an older copy a download does nothing; open Macaroonie in the phone&apos;s browser instead.
      </P>
      <P>
        More mobile-optimised pages will appear on the <strong>/mobile</strong> hub screen
        over time — it's a home screen of tiles, two to a row, one per available mobile module,
        with <strong>Pepper</strong> in a bar at the bottom (for people who can use it; Pepper has no tile):
        type a question and tap Send, or hold the microphone, speak and let go. The Pepper page opens with your
        question sent in your current chat.
        <strong> Expenses</strong> is the second one: it shows a whole week (Monday to
        Sunday) of petty cash expenses, with the week's cash, card and VAT totals at the top.
        Use the arrows to move a week back or forward, tap the week to jump to any date, or
        <strong> Back to this week</strong>. Each day has its own <strong>Add</strong> button,
        and tapping an expense opens it to edit (snap a receipt photo with your phone's
        camera: the photo shows the full width of the sheet so you can read the receipt, with{' '}
        <strong>Retake</strong> for another and <strong>Remove</strong>). <strong>Split it into parts</strong>{' '}
        makes one receipt several expenses, and <strong>Read a card statement</strong> turns a statement into
        expenses to tick (see Cash-up, Petty cash). Submitted days are marked and locked. <strong>Supplier orders</strong> is the third: pick a
        list, fill in quantities and place the order, then send, print and book in deliveries, the
        same screens as the desktop Supplier orders page. <strong>Cash-up</strong> is the fourth: a plain list of the
        week's days with status, income and variance at a glance — tap a day to open the
        full declaration, which also lists the <strong>wages paid today</strong> (they count in
        that day's variance; wages with no Paid on day only count in the week).{' '}
        <strong>Wages</strong> has no tile; it opens from Today&apos;s wages task: the week's wages list, one card per person with Total,
        Paid (tap <strong>Full</strong> to pay the cash part), Paid on and Notes. Typing a Paid
        amount or tapping Full sets Paid on to today when you're on this week. On the phone the
        Bank transfer column and Paid on for all are left out (a person paid partly by bank
        shows the bank amount under their name); use the desktop Wages page for those. Tap{' '}
        <strong>Save</strong> to keep changes.
      </P>
      <P>
        On the phone the <strong>H&amp;S Dashboard</strong> is for logging checks only: switch
        between your dashboards with the tabs (the small arrows scroll them when there are
        more), tick checklists and enter temperatures. Adding, removing and arranging cards
        and dashboards is done on the H&amp;S Dashboard in the office admin. It shows any card
        the dashboard holds, cash and rota ones included, with the same date bar as the desktop.
        The dashboards you make on the Dashboards page aren&apos;t on the phone.
      </P>
      <P>
        <strong>Today</strong> is the first tile: the same list as Home in the office
        (Late, Now, Next, Later) in one column. Fridge, hold, cooking and checklist tasks open
        their form right there; the rest open the phone&apos;s own page (Supplier orders on the order,
        Cash-up, Online orders), or the office site when the phone has no page for it (the H&amp;S
        action log). The other tiles show how many things there are to do in their area today:
        a red number when one of them is late, amber otherwise. The numbers are for the venue
        picked on the Today page (its name shows on the Today tile when you have more than one).
      </P>
      <P>
        If you open the regular desktop admin portal on a phone held upright, you'll see a
        pop-up offering to switch to this mobile view — tap <strong>Open mobile
        view</strong> to jump straight there, or <strong>Stay on this page</strong> to keep
        using the desktop layout. It only offers once; dismissing it (either way) won't ask
        again on that phone.
      </P>
      <P>
        Beyond that one-time pop-up, whenever you're on a phone-sized screen you'll also see
        a small floating <strong>Mobile view</strong> button in the bottom-left corner of the
        regular desktop admin pages — tap it any time to jump to <strong>/mobile</strong>. The
        phone app itself has no link back to the standard view: it's the phone app, and the full
        admin is at office.macaroonie.com.
      </P>
      <InfoBox type="tip">
        This is the same login and the same restaurant data as the desktop admin portal —
        there's nothing extra to set up. If you're not signed in, it takes you through the
        normal login first.
      </InfoBox>
    </section>
  )
}
