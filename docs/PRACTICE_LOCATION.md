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
code that says why: the list of locations, making and removing the practice location, finding a device.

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

## 6. Where the build stands (26 Dec 2026)

Step 1 on a branch, not finished. Done: migration 422 (the rule on every table that holds a venue's rows), the
request's world (`practiceNow()`, `atPractice()` in `api/src/config/venueLimit.js`), a venue of the other world not
found (`middleware/venue.js`), work on what the whole group shares done outside the practice location
(`wholeGroup()`: allergen checks would have been worked out from the practice location alone),
`/api/practice-location`, and the sweep. It finds the practice location's rows without the rule it tests: with the
rule taken off a table it names the leak (its first version looked with the rule, and saw nothing).
Left in step 1:
- `report_runs`, `report_print_links`, `report_files`: a stored result; a report's cache has to be kept apart by world,
  as it is by limit (`reports/run.js`);
- the group's own settings changed from the practice location (order lists, purchasing settings, designs, a shared
  kitchen flow): on purpose for now, listed in the sweep (`FOR_EVERYONE`), to decide one by one;
- the office's list of locations, and its header.
Measured (120,000 order lines, 200,000 till lines): tables with their own venue cost nothing; a table that knows it
by its parent takes about 0.15 s more on a sum of all its rows, nothing for one row. `venue_sees()`, which venues per
person (416) uses for the same tables, took 12 s on that sum: worth changing there too, for logins limited to certain
venues.
