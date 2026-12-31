# A practice location in each group

The owner, 26 Dec 2026: "i need practice location within each tenant", and of the two ways, "Make it a
real location": one of the group's own venues, on its live menu, marked as practice, not a group of its own
(`docs/RESTAURANT_SCENE.md` 8). Its sales must never be in a real figure.

## 1. The rule

A venue with `venues.is_practice` **isn't there** for anything that hasn't asked for it: no page, report,
job, website, email or total. The database enforces it, in every transaction, system mode too. So what
nobody thought of leaves it out, and forgetting something shows as a practice page that is empty,
never as a real figure that is wrong.

`app.practice_venue`, set at the start of a transaction, says which world it is in:

| Setting | Rows of practice venues | Rows of real venues |
|---|---|---|
| nothing (the default) | hidden | seen |
| a practice venue's id | that venue's seen | hidden |
| `both` | seen | seen |

What the whole group shares (menus, items, recipes, designs, roles) is seen in both. `both` is only for
code that says why: the list of locations, making and removing the practice location, finding a device. The migration
runner asks for it too (28 Dec 2026): a migration changes a practice venue's rows as it does a real one's.

## 2. How it is enforced

- **The database.** A second restrictive policy, `practice_limit`, on every table that holds a venue's
  rows, by the class the table already has for venues per person (`api/src/config/venueTables.js`).
- **The request.** The office sends the practice location it is at (`X-Practice-Venue`) with everything it
  asks; the API checks it is one of the group's. A device's requests are in its own venue's world.
- **Doors opened on purpose**, each named here: the office at the practice location, its tills, kiosks,
  kitchen and menu screens, the live restaurant and its simulated staff.

## 3. What the whole group shares

- **The menu is the real one.** Changing it from the practice location changes it for every venue. The page says so.
- **Guests, loyalty and vouchers** belong to the group, so the practice location has none: no member, points,
  reward or voucher at its tills and kiosks, and a guest's record is never made or changed there.
- **Ways out**: no email, notice, web post, real card payment or print to a real printer from it.

## 4. How it is proved

`api/test/practice-sweep.test.mjs`: a group is filled and every read is asked; then a practice location is
made and filled the same way, and every read asked again must answer the same. Then, at the practice
location, no real venue's row is seen or changed.

## 5. Steps, each a pull request

1. The mark, the policy, the request's world, the list of locations and the sweep.
2. Devices, the ways out, and what the group shares (section 3).
3. An owner makes it from a real location and brings it up to date; the live restaurant, switching devices on
   and the simulated staff work there; "Practice" on every page while the office is at it.

## 6. Where the build stands

**Step 1 built 26 Dec 2026** (migration 423). Nobody can make a practice location in the office yet, so nothing shows of it.
- A venue of the other world isn't found, by `requireOwnVenue()` and in a body (`middleware/venue.js`).
- What the whole group shares is worked out outside the practice location (`wholeGroup()`): allergen checks asked for there
  would have been worked out from that one venue, over the real ones.
- A report's run, file and print page and a chat with Pepper are stamped with the world they were made in.
- The sweep finds the practice location's rows without the rule it tests. Its first version looked with the rule, and saw
  no leak with the rule taken off three tables.

**Step 2 built 26 Dec 2026** (migration 424): a till, kiosk, kitchen screen or menu screen linked at the practice
location works there as anywhere, and only there.
- A device, a signed link (live kitchen, test kitchen, kiosk preview) and a receipt's page are looked up in both worlds
  (`findAnywhere()`), then the request is in their venue's world whatever it sends (`serveVenue()`).
- Guests, members and vouchers aren't seen, made or changed from it (`practice_none`, held by the database): a booking
  taken there is linked to nobody, and its tills and kiosks have no loyalty or vouchers.
- Ways out: emails, notices, report posts, live card machines and live Stripe keys, by `isPractice()`, as in a practice
  group. An email asked for there is worked on there by the queue. A ticket is kept as printed (a trigger), and a venue
  hub can't be linked. The jobs that go round every venue (prints due, learned prep times, reminders) leave it out.
- Order, return and transfer numbers and a screen's code are counted apart (`practice_venue_id` stamps, `everyVenue()`):
  one taken there, which real work can't see, would have refused every real one after it. A promotion's code is still one
  for the group: a code used there can't be made again at a real location.

**Step 3 built 26 Dec 2026**: an owner or admin makes it on the Venues page (since 30 Dec 2026 on the Live restaurant page, section 8; `services/practicePlace.js`), brings it up to
date and removes it. Only the venue's own rows are copied; what the group shares is the same row in both. The live
restaurant's devices, staff and customers work there.

**Left**:
- printers aren't copied (menu screens and walls are since 29 Dec 2026), and a promotion only for the real venue isn't there;
- its tills and kiosks don't say Practice themselves: they show the location's name;
- what the group shares can be changed from it: order lists, purchasing settings, designs, a shared kitchen flow, items
  (`FOR_EVERYONE` in the sweep). On purpose for now, as the menu is;
- the phone app and the installer don't offer it.

**Cost**, on 120,000 order lines and 200,000 till lines: a table with its own venue, nothing; one that knows it by its
parent, about 0.15 s more on a sum of every row, nothing for one row; an ordinary page, under a millisecond a query.
`venue_sees()`, which venues per person (416) uses for those same tables, took 12 s on that sum
(`docs/claude/outstanding/core.md` 785).

## 7. A copy for every venue, and practising together

The owner, 27 Dec 2026: "i need to be able to have any restaurant as practice restaurant", "one pin, but also use actual
staff", and several people taking different roles at once. Built the same day (migration 428):

- One copy a venue (`practice_venues.copied_from` is unique), named after it (in the list of venues until 30 Dec 2026, section 8).
  A copy is a world of its own: it sees neither the real venues nor the other copies.
- Turning a trading venue itself into practice was offered and not chosen: its past sales would leave the real figures.
- **PINs**: the venue's staff are at its copy with their till roles and own PINs, as the copy has the venue's PIN salt.
  Nothing of their pay is copied. One more PIN, the same at every copy of the group, signs in as Practice. It is kept
  readable (`practice_venues.pin`) and shown, as it opens nothing but practice tills.
- **Who may play**: whoever has the venue has its copy (`personVenues()` adds it to a limited login's venues). There, View on
  Store tech switches devices on, links the code they show and starts the simulated staff. A real tablet still takes Manage.
- **Together**: each device has one person (`scene_links.taken_by`, shown on the page). Someone else's stays theirs until
  its code is linked by another. The simulated staff do what nobody has taken.
- A venue with no floor plan saved gives its copy the sample one, so devices can be switched on at once.

## 8. A view of the live restaurant, not a venue in the list

The owner, 30 Dec 2026: "user never sees practice restaurant in drop down venue list (unless it is an actual venue set up as
practice/training venue ...). If user opens live restaurant for live venues, there should be button next to drop down to switch to
practice view, next to it button to bring practice version up to speed. ... pin code should be show there as well. sync should sync
layout changes from live to practice, but not the other way around, live changes can be done by instructing pepper explictly to apply
practice layout and equipment to live, or manually." Built the same day, no migration.

- **In the bar, on the Live restaurant page and its store designer only** (`PracticeSwitch.jsx`): Live or Practice, Update practice (owners
  and admins), and in practice the till PIN. The bar names the live venue in both views, and its list has the real venues only.
- **Any other page is the live venue's.** `PracticeEnds` clears the choice and loads the page again, in the office and in the phone app. So bookings, cash-up,
  stock and reports are no longer practised at a copy: that is what a training venue is for (section 9).
- **The Venues page has nothing of it any more.** Making, updating and removing it are where it is used.
- **One way by itself**: Update practice takes the live venue's setup and layout. A layout of practice's own is kept first, as an earlier plan of the copy.
- **The other way only when asked**, by hand (**Use this layout at ...** below the picture, asked first) or by telling Pepper (a card). What goes over is the floor plan: rooms,
  levels, equipment, finishes. The live plan before it is kept, the venue's own devices and settings aren't touched, and each stands where its copy does in
  practice. A till added in practice is a place there, not a device: a real one is linked to it afterwards. Store tech at Manage, as for saving a plan. Undo puts back the plan and the places.
- **What was looked at is what is used**: both versions go with the request, and it is refused when either was saved since.

## 9. A training venue

The owner, 30 Dec 2026: "unless it is an actual venue set up as practice/training venue, in which case this should have a flag to be
ignored in sales reports unless user specifically selects practice venue in the report ... these options are not available if it an
actual training site". Built 31 Dec 2026, migration 443.

- **An ordinary venue with a mark**, `venues.is_training`, switched on the Venues page (Change, **For training**). Not a practice copy (`practice_venues`): that would hide it, its guests, its
  loyalty and its numbers from the group, and couldn't be undone without moving rows between the two worlds. The mark goes on and off freely.
- **Its rows are left out of what adds venues together, in the database.** `app.venues_left_out` on a transaction names venues, and `practice_hidden()` hides them with the copies:
  every table with a venue's rows has that policy already, so no report or query had to change. Empty (nearly always), nothing is different.
- **Picked, it is there.** A report picks it with its venues choice or a filter on the venue or its name (`pickedVenues()`). What a report's usual choice was doesn't count once another is made.
- **Every report, not only sales.** One rule for all of them, said in a line on the report: "Without Training kitchen, which is for training".
- **Outside reports**: the sales calendar, dish margins, menu engineering, recipe coverage and the Overview's numbers for today. Lists that show each venue on a line of its own keep it.
  Loyalty and gift vouchers keep it too: points and vouchers given there are owed to real guests.
- **With every venue for training** nothing is left out: there is nothing else to show.
- **No practice restaurant**: no switch, Update practice or PIN on the Live restaurant page there, and a copy can't be made of it. One it had before is kept, and is back when the mark goes.
- **Everything else is real**: it prints, sends emails, charges cards, and guests find it unless it is hidden. Said in the window and in Help.
- **Someone limited to certain venues** can't change the mark: it changes what everybody's reports hold.
