# Digital signage

**Status: all five steps built on 30 Dec 2026 (migration 441), on the owner's "do all steps at once please", with the
recommended answers to section 7.** Planned from `main` at 4067268. Area: screens. How it works now is in
`docs/claude/areas/screens.md`, what it left in `docs/claude/outstanding/screens.md` 830 to 834. Section 8 says where the
build differs from the plan below.

The owner's words, 30 Dec 2026: "secondly Menu Boards - i want to generalise it as digital signage". (The first part of that
message, a customer display for tills and kiosks, is another piece of work, in the till's area.)

## 1. In short

1. **Most of it is there.** A board already holds pictures, video, scrolling text, a clock and order numbers beside the menu,
   at any size and either way up. Playlists already go by date, weekday and hour. The menu is the only thing that makes it
   look like a product for menus: the names, the empty start, and that everything has to be drawn as a board first.
2. **What is really missing** is five things: showing something without designing a board, a message on every screen at once,
   screens grouped by where they hang, starting points that aren't a menu, and a venue's own content beside the group's.
3. **The way to do it:** keep the boards, playlists, walls and the player as they are, and add to them. Nothing already
   linked, placed or copied has to change.
4. **Five steps**, each useful alone. Step 1 first: the names, and a picture, a video or a QR code on a screen in a minute.

## 2. What is there and what isn't

Each line was checked in the code, not in the notes.

| A signage product has | Ours | Where |
|---|---|---|
| Any size, either way up, 4K, several screens as one picture | **Yes** | `BOARD_SIZES`, `screens.rotation` / `fit`, `screen_walls` |
| Goes on without the internet, screens in step, transitions, animation | **Yes** | `screen/player.js`, `screen/sw.js`, `playlistPosition()` |
| Shown by date, weekday and hour | **Yes**, for each board in a playlist. Not past midnight in one line: `scheduleProblem()` refuses it | `boardOnAt()` |
| Pictures, video, moving text, a clock | **Yes**, as parts of a board. A playlist holds boards only (`screen_playlist_items.design_id` is required), so one poster means making a board first | `BLOCK_TYPES` |
| Something to show when nothing is on | **No**, the screen goes black | `showNothing()` in the player |
| QR code | **No** part for it. The drawing exists (`shared/qr.js`) and the player already loads it | `BLOCK_TYPES` |
| Ready-made starting points | **No** in the office: a new board is empty. A menu board and an order board can be laid out for you, only from the live restaurant | `NewBoardModal`, `shared/screenBoards.js` |
| An offer, a review, opening times that fill themselves in | **No** parts. The data is there: `promotions`, `reviews` (approved ones), `website_opening_hours` | |
| An event, a job advert, the hygiene rating | **No**, and nothing in the database holds them (local events are other people's) | |
| Grouped by place: counter, window, dining room, staff room | **No**: a name only | `screens` |
| One message on every screen now | **No** | |
| The group's content with room for the venue's own | **Half**: boards and playlists are the group's, shared by every venue. A venue has none of its own, and someone limited to their venue can't make or change any | `venueAccess/screens.js` |
| What was shown and when | **No**: only what each shows now, overwritten each minute | `screens.status` |
| A web page | **No** (section 5) | |

## 3. Names

What people read changes; what the code is called doesn't. The project's rule is not to rename for its own sake, and the
addresses, tables, the permission's key (`screens`) and the `screens.` address of the player aren't read by anyone at work.

| Now | Then |
|---|---|
| Menu screens (menu entry, page) | **Digital signage** |
| Screen board designer | **Signage boards** |
| Screen playlists | **Signage playlists** |
| Screen walls | **Signage walls** |
| Add a menu screen | Add a screen |
| Menu screen, in a list with tills and kiosks (Device status, the installer, the Android app, reports, Today, Pepper) | **Signage screen** |
| Menu screens (roles and access, Help, Docs, Reports) | Digital signage |

- The four entries stay under Store tech, in the same places. A menu a group renamed itself keeps its own words, as with the
  plainer names (migration 403).
- "Menu board" stays the word for a board that shows a menu. Search finds the pages by the old names too.
- "Signage screen" is there because "screen" alone is also a kitchen screen, and soon a customer display.
- The live restaurant's own words ("Menu screens" as a thing to hang) belong to the sessions at work there: they are asked, not
  changed from here. The Android app's word changes with its next build.

## 4. The steps

The times are Claude's own, from the scale in `docs/claude/estimates/README.md`: building with tests, browser check and notes.
Checks on GitHub and the deploy come on top.

### Step 1. Not only menus (50 to 80 min)

- The names of section 3.
- **A picture or a video straight onto a screen, or into a playlist**, with no designing. Underneath it is a board holding that
  one picture, marked as such and left out of the Boards list, so walls, transitions, the live restaurant, practice copies and
  reports need nothing new. Fill or fit, as for a board.
- **A QR code part**: to the website, a booking page, the ordering page, a review page, a job advert or any address. The
  address goes through `webLink()` (rule 18).
- **What shows when nothing is on**: a playlist gets one board, picture or nothing for that time.
- Times past midnight (22:00 to 02:00) in one line. It belongs to `boardOnAt()`, which every place already asks.

### Step 2. Places, and a message on every screen (45 to 70 min)

- **Where it hangs**: Counter, Window, Dining room, Waiting area, Staff room, or a word of their own. The list goes by place, and
  a board or playlist can be put on every screen in a place at once.
- **Show a message now**: a few words, on every screen of the venue or of some places, over everything or as a strip along the
  bottom, for 15 minutes, an hour, until closing or until taken off. It says how many screens have it, and which didn't answer.
- Sending and stopping one is everyday work, so the permission gets a **Use** level: messages and changing what a screen shows,
  without changing boards. Someone limited to a venue sends to their venue only.
- Not a fire alarm: a screen with no internet doesn't get it. Help says so.
- Walls: the message is drawn on each screen of a wall by itself, so it can be read.

### Step 3. Starting points (50 to 80 min)

- New board asks **what it is for**: a menu, an offer, an event, opening times, we are hiring, a staff notice, welcome, a big
  picture, order numbers, or empty. Each is laid out for the size picked, in the group's own colours and fonts, and is an
  ordinary board after that. They grow in `shared/screenBoards.js`, beside the two that are there.
- Parts that fill themselves in: **opening times** (the venue's own), **venue details** (name, address, phone, website, so one
  board fits every venue), **a review** (approved ones only), **an offer** (a promotion that runs now, gone when it ends).
- Pepper writes their words with the button that is there.
- The hygiene rating: typed for each venue with its date. What may be shown, and whether the official picture may be used, is to be
  checked with the Food Standards Agency's rules first. Nobody has.

### Step 4. The group's and the venue's own (60 to 100 min)

- A board or playlist belongs to the group or to one venue. A venue's manager makes and changes their own, and sees the group's
  without changing them.
- A group's playlist can hold **the venue's turn**: each venue's own things show there, and it is skipped where a venue has none.
- This changes who may read and write two tables that every venue shares today (`shared` in `config/venueTables.js`), so it is
  the step with the most to check: limited logins, practice copies, the live restaurant's picker.

### Step 5. What was shown (35 to 60 min)

- Each screen reports how long it showed each thing each day, also for the time it was offline. A report and a line on the
  screen's settings. Worth it once somebody outside the restaurant asks for proof: a brand, a franchisor, a supplier who pays for
  the space. Until then it is a table nobody reads.

Step 1 is best first, as it makes the name true. Step 2 is next: it is what people buy signage for once screens are up. Steps 3
and 4 can change places. Step 5 waits for a reason.

## 5. Left out, and why

- **A web page on a screen.** Many sites refuse to be shown inside another page, it stops when the internet does, and its words
  and pictures aren't ours to check. A picture and a QR code do the job.
- **Social media feeds.** They need each network's permission and show what strangers write. Approved reviews are the safe form.
- **Turning TVs on and off.** A web page can't. The TV's own timer can, and Help should say how.
- **Selling the space** to advertisers.
- **Something to touch.** Kiosks and the customer display do that.

## 6. What must stay as it is

- A menu's content comes from the live release (rule 14). Prices, allergens and sold out marks are drawn by `shared/screenLayout.js`
  in the player and the designer alike; new parts go there too, never beside it.
- A new part with data of its own is answered only for a screen whose boards hold it, and shows only what the person who placed
  it may see (the Store status part's two rules in the area notes).
- `screenConfig()` stays the one answer to "what does this screen show". The live restaurant and the live kitchen view read it, so
  a message and a venue's turn are worked out there, and an old player that doesn't know a new field goes on showing its board.
- Migrations: 441 is kept for the first one. Later ones take the next number on `main`.
- The customer display builds its own small designer. If a part of the board designer is to be shared, that session is told
  first ("Customer display: a screen for guests at the till, a kiosk or on its own").

## 7. For the owner

1. **The name.** Digital signage, with Signage boards, playlists and walls under it, and "signage screen" where it stands beside tills
   and kiosks? *Recommended.*
2. **What comes first.** Step 1 (names, a picture, video or QR code straight on a screen) or step 2 (a message on every screen)?
   *Recommended: step 1.*
3. **Who decides what a venue shows.** The group alone, as now, or the group with a turn for the venue's own? *Recommended: a turn
   for the venue's own.* It decides step 4 only; steps 1 to 3 are the same either way.

## 8. Where the build differs from the plan

- **The hygiene rating** has no part of its own. The Food Standards Agency lets a business show the pictures of its current
  rating, and only the current one, and a rating typed here would go out of date unseen. Help says how to show its picture.
- **A message lasts** 15 minutes, an hour, the rest of today (to the venue's next start of a day) or until it is taken off. Not
  "until closing": closing times aren't always filled in.
- **What was shown** is counted by the screen and kept for 31 days on it, so a month offline is not lost.
- Several of a venue's own playlists can take its turn, one after another by name.
- The Android app's word changes with its next build, and the live restaurant's own words are left to its sessions.
