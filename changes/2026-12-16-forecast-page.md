# Sales forecast: the Forecast page

- **Forecast** (main menu, under Money) is new: each venue's manager types what they expect each day to take, week by week, beside last year's same weekday and the actual sales (so far today, Waiting where a figure isn't in yet). Save and Discard; moving to another week or venue with figures not saved asks first.
- A day's figure can change until the day starts (the venue's day start, 04:00 unless set otherwise); started days are locked. A save made on another device in the meantime is refused and the page loads the latest figures.
- Type a day as one **Total** or **By channel** (Till, Online orders, Kiosk, ...). Someone who can't see every channel forecasts only theirs, and a total typed by someone who sees everything shows Kept for them.
- **Settings** per venue: the level (Daily, Per part of the day, Weekly; a new level applies to weeks with no figures yet), parts of the day (named times on the half hour, dragged into order; a part with figures is kept for them when deleted or re-timed), **Count Delivery apps from Cash Recon** (a new channel, Delivery apps, off by default), Pepper's notes, and **Use for every venue** (a part another venue already has with the same name and times stays as it is, with its figures).
- The Local info calendar shows the manager's forecast on the days to come, in grey italics, with a link to the page in the day's window.
- New permission **Sales forecast** (View, Use, Manage): owners and admins Manage, operators Use, viewers none; custom roles get Manage where they manage Till reports or Cash Recon, View where they see either. The page also needs view of Till reports, Online orders or Cash Recon.
- While Macaroonie is being tested the figures include the till's generated test sales, and the page says so when they do.
- Migrations 351 (module, tables) and 352 (the menu link after Till reports).
