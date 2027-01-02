# Outstanding: screens

What is not built, known limits and follow-ups in this area (`docs/claude/areas/screens.md`). Item numbers are the old CLAUDE.md numbering, kept so earlier references still work; a new item takes the next number after the highest in any file of this folder. Check the live code before calling anything here pending.

**22. Menu screens — follow-ups** *(shipped with migration 166)*
- Walls and synced playback tested with two Chromium windows on one machine only. On real screens: check the bezel gap looks right, and that the boards change together (the clock is set to within a round trip; a screen with a slow connection can be a few tens of ms out).
- Videos: MP4 (H.264) is the safe choice; WebM / VP9 depends on the device. A video block always starts muted; sound only plays where the device allows it (Fully Kiosk: allow autoplay with sound). A video can't be longer than the board's time in a playlist without being cut (use Video length). No transcoding or resizing: a 4K video on a weak TV box may stutter.
- The video cache keeps every video the screen's boards use; there is no size limit, so many large videos can fill a small device. Videos are downloaded one at a time after a change.
- Dropping files: up to 10 at a time; the website canvas only replaces pictures on Image, Hero and Story blocks (other blocks get an Image block after them); dropping onto the Gallery block doesn't add to it. Not tried with a real OS drag on an iPad (the tests dispatch DragEvents with real files).
- Not tried on a real Android TV box, a TV's own Chrome, or Fully Kiosk yet (install, full screen, wake lock, a portrait screen turned by `rotation`, memory over days). First real use: leave a screen running for a day and check the admin's last seen / showing.
- Google Fonts are fetched by each screen (cached by the service worker after the first load); a screen that first starts offline shows fallback fonts until it has been online once.
- A playlist with nothing on now shows black; there is no "fallback board" setting.
- Times can't run overnight (22:00 to 02:00): split them into two times (22:00-23:59 and 00:00-02:00).
- Board images and dish photos come from wherever they are stored (relative `/uploads/...` on the screens host, or S3 URLs); a very large photo is shown as is (no resizing for screens).
- ~~The designer has no undo; Discard is reloading the page without saving.~~ Done 23 Dec 2026 (Counter step 11).
- Sold out from the till needs the till to be online (it isn't an event in the till's outbox).
- Order ready boards that show only some orders (migration 237) filter on the screen, from the venue's whole feed (40 numbers a column): at a very busy venue a filtered board can miss orders beyond those 40. Filters are by order type and revenue stream name only (not by till, kiosk, dish or section); GloriaFood orders have no stream; orders already in the kitchen when it shipped have no stream either. Not tried on a real screen (the renderer is shared with the designer and unit tested; the designer was tried in Chromium).

**85. Menu screens: what the Store status block (28 Nov 2026) left for later** *(shipped 28 Nov 2026, no migration; the Tech board itself is item 84)*
- **Cloud only**: the block reads `GET /screen-api/tech` from the cloud every 45 s; with the internet down it keeps the last answer and judges it on its own clock (a till turns Offline when its 5 minutes are up, as on the Tech board), says Not updated since after two missed reads (`TECH_STALE_MS`), and the venue hub doesn't serve it, unlike order numbers. Nothing is pushed: a till that **comes back** shows on the next read (up to 45 s on the screen, up to a minute on the Tech board); going down flips on both at the same moment (28 Nov 2026).
- **The live kitchen view leaves it out** (`{ hidden: true }`): a board with both an Order status block and a Store status block shows only the orders there.
- **Room for the strip and the key is an estimate** (`linesFor()`): very long kit names or a narrow block can still push the key's last line out of the block; make the block taller, the words smaller or turn the key off. The group names take the board's heading font, the rest the body font; the states' colours can't be changed.
- **Who sees it is up to the person who places it**: the block names the kit, so it is meant for staff screens; a screen only gets the kit when one of its boards has the block, but nothing stops that board being on a screen guests see. There is no PIN or hiding by time of day. The tills and other kit show only when the block was placed or last saved by someone with Store tech view (`opts.kit`, `stampTechBlocks()`); once stamped, a Screens-only editor can still put that board (or a copy) on any screen they pair, as with any board's content. Boards saved before the stamp existed (none in production: the block and the stamp shipped together) show the menu screens only until someone with Store tech access saves them; since 28 Nov 2026 the block says so on itself (Tills and other kit hidden: someone with Store tech access must save this board), and a block showing only some kinds names them over its health hexagon (Tills and printers only).
- Tried in the player in Chromium at 1920 x 1080 and in the designer at 1280 px, not on a real TV, Fully Kiosk Browser or the Android app.
- **Previews (28 Nov 2026)**: the admin's previews show a venue's real kit through the Tech board's own read; where there is no venue (a board or playlist on no screen at a company with several venues, Board designer's cards with Every location) or the block shows the tills and other kit and the viewer has Screens access only (a block of menu screens only shows the real ones), they show example kit marked Example; a failed first read of the kit shows the example saying so. Board designer has no As at pick of its own: its cards follow the location picked on Menu screens. Example order numbers stay in every preview (there is no admin read of a venue's order board feed). The designer's Play shows the picked venue's kit too (no example to animate). The previews read the kit every minute and judge it every 30 seconds, as the Tech board does.

**357. Pepper writes a board's words: the fit is a guess** *(noted 17 Dec 2026, Pepper in the designers PR 5)*
- Pepper is told each box's size, font size and a rough fit (characters per line at 0.55 of the font size, lines at 1.2), not the font's real measures or the menu list's own rows, so its words can still overflow a block; the person checks on the board. A measured fit (the renderer's own text metrics in the designer) would be the stricter rule.
- A block shown in capitals (`upper`) is sent with `shown_in_capitals`, but the rough fit doesn't count capitals as wider, so a heading in capitals overflows sooner than `fits_about` says.

**358. Pepper writes a board's words: what the designer still lacks** *(noted 17 Dec 2026, Pepper in the designers PR 5)*
- ~~The board designer has no Discard and no leave guard~~ done 23 Dec 2026: Discard changes, Undo and Redo, and leaving asks first.
- `usePepperProposal()` in the board designer has no automated test outside a browser check (the admin has no DOM test runner), and this PR ran no browser check (consolidated testing): the lock, Stop waiting from a closed block panel, Undo after an edit and the save line are checked by reading the code only.
- A Save of a board still doesn't check that its menu, section and dish ids are the group's (the board route takes the layout as it comes); Pepper's route only reads names for uuids the group has, so it can't leak another group's names, but a layout naming another group's menu is still saved.

**359. Pepper writes a board's words: limits by choice** *(noted 17 Dec 2026, Pepper in the designers PR 5)*
- Pepper names a menu list's dishes from the version the designer shows (Live prices or Draft prices), while the screens always show the live menus: words written over Draft prices can name a dish that isn't live yet.
- Words only: no Pepper for dish names, descriptions, section names (the menu's own, in Menus), the Price block's "from" word, the Sold out wording, a picture's words or a playlist; and no "suggest a layout" that adds, removes or moves blocks.
- Pepper's chat can't write a board's words (as for the email designer, item 340).

**811. Adding a device before there is one** *(29 Dec 2026)*
- Menu screens, tills, kitchen screens and kiosks can be added now and linked later. A venue hub can't: its installer makes it on the PC.
- The installer app only adds one with its code: adding one to wait is done in the office.
- With several waiting, a code typed in an Add window (or scanned with the installer) starts on "A new one"; only when exactly one waits is it picked already. Link a device on the right row avoids the choice.

**830. Digital signage: not seen on real screens** *(30 Dec 2026, migration 441)*
- Everything was tried in Chromium only, on one paired player: a message on a real TV, a QR code read by a phone from where guests stand, a video put straight on a screen, a screen that is off the internet for days, and a turned screen with a message.
- The fonts of the starting points come from the group's brand; how they look with an unusual font was not tried.

**831. Messages: what they don't do** *(30 Dec 2026)*
- A screen with no internet doesn't get one (it isn't passed on by the venue hub). Two at once: the newer one shows. No sound, no picture, no set times ahead, and no ready-made messages to pick from.
- The phone app has no page for it (Pepper sends one and takes one off since 1 Jan 2027, on the phone too).
- What was sent stays in `screen_messages`; no page or report lists the old ones.

**832. Parts that fill themselves in: limits** *(30 Dec 2026)*
- Opening times know the special days of the next 14 days: a screen offline longer shows the usual week. They come from the saved website settings, not only the published ones.
- Left to pick itself, an offer is one the till gives. One for online orders only has to be picked, and says so. One with a code is never there. A used up offer leaves with the screen's next check for changes.
- No part for the hygiene rating (`docs/SIGNAGE.md` 8), an event calendar, the weather or social media.
- Order online and Book a table lead to the group's website address also when the site isn't published yet.

**833. What the screens showed: limits** *(30 Dec 2026)*
- It is the screen's own count: a TV that is off, or on another input, still counts. A message isn't counted. Taking a screen off deletes its counts with it.
- Nothing older is deleted: a row for each screen, thing and day.
- A screen started with no internet and a wrong clock counts under that wrong day, and the count is dropped once it is online. Moved to another venue, it starts afresh: what it hadn't sent (up to 10 minutes) is lost.

**834. A venue's own: limits** *(30 Dec 2026)*
- Whose a board or playlist is, is chosen as it is made; to change it, copy it. Pepper can't write the words of a venue's own board for someone limited to certain venues.
- The live restaurant (`shared/scene`, `components/scene`) still says Menu screens in its own words; its sessions were at work there.
- A practice copy has the venue's own boards and playlists as they were when it was copied.
