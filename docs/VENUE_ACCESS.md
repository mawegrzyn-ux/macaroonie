# Venues per person

Which venues a login can see and work at. Story `inventory.venues-per-person`. Written on
26 Dec 2026 before the code, and attacked before it was built (section 9).

A limit people trust and that leaks is worse than none, so this is enforced in one place, by the
database, and anything nobody has dealt with is refused.

## 1. Who is limited

1. Nobody to begin with. `users.venues_limited` is false, and that person has every venue.
2. With it true, the person has the venues listed for them in `user_venues`, and no others. An
   empty list is **no venue**, never every venue (their only venue may have been deleted).
3. A venue added to the group later is not on anyone's list until an owner adds it.
4. An owner or admin (`users.role`) and a platform admin always have every venue, whatever is
   stored. Made owner, the list is kept but not used; made something else again, it holds again.
   A role of the group's own is `operator` underneath, so it can be limited.
5. Only an owner sets a list, on Logins, and never their own. An owner has every venue, so nobody
   can give a venue they don't have.

## 2. What the limit means

Another venue's data is neither read nor changed, by any door. "Every venue", or a list that names
no venue, means the person's venues.

## 3. How it is enforced

Three layers. Each refuses on its own.

**The database.** `requireAuth` works out the limit on every request (never kept in memory: the API
runs as several processes) and puts it on the request. Every transaction made while serving that
request (`withTenant()`, `withReport()`) sets `app.venue_ids`. Each table that holds a venue's
data has a second, RESTRICTIVE row policy: with `app.venue_ids` empty it lets everything through,
and with a list it lets through only rows of those venues. A route, report or Pepper tool that
forgets the limit still gets only those rows, and a total adds up only those rows.

Every tenant table has one class, written in the migration and in `api/src/config/venueTables.js`:

| Class | A limited person gets |
|---|---|
| venue | rows whose venue is theirs. A row with no venue: seen where that means "for every venue" (a menu), hidden where it means "not known" (an invoice nobody has placed) |
| ends | a stock transfer when either end is theirs |
| parent | rows whose parent row they can see (an order's lines, a count's lines). Eleven stock and delivery tables look the parent up in the policy itself (migration 426), for speed; the rest call `venue_sees()` |
| scope | something made from data and kept (a report run and its file, a chat, a deck): only when it was made under a limit no wider than theirs now. The row stamps the limit it was made under by itself |
| shared | everything, read-only: the group's set-up. A change is an error, whatever the route |
| group | everything, written too: what a day's work makes (a guest, a loyalty visit), and a person's own things |
| hidden | nothing |

**System mode** skips tenant row security on purpose. While a limited person's request is served,
`systemSql` and `withSystem()` throw, unless the code says why in `asSystem(reason, fn)`.

**The route.** One hook, beside `refuseOtherTenantsVenues`, on every route:
- the route must have an answer in `api/src/venueAccess/<area>.js`: `open`, `group` (refused: it
  changes something every venue shares) or `later` (refused: not ready). No answer is refused.
- any id, under any name, in the address, query or body that is a venue of the group and not
  theirs is refused (403, `venue_limit`), whatever the route does with it.

## 4. What belongs to the whole group

Menus, items, suppliers, recipes, customers, loyalty members, vouchers, designs, the website,
settings, roles and staff logins. The plainest safe answer:

- **Seen** as the person's role allows. Figures beside them (a guest's visits, an item's usage)
  count only the person's venues.
- **Not changed**: it would change another venue. Refused with "This is shared by every venue, so
  it needs a login that has every venue."
- **The exceptions** are what a day's work at a venue makes: a guest's record (made,
  put right or unsubscribed from Customers, whichever venue they went to: a guest is everyone's), and a person's own things (pins, notices, chats, their own reports).

Staff on the rota and in Cash-up belong to a venue, so only the person's venues' staff show.

## 5. Stock levels per venue

*Built 26 Dec 2026, migration 418: `api/src/middleware/stockLevel.js`. It governs the Stock pages, routes and tools. A delivery
booked in follows Supplier orders, and reports follow the role.*

`user_venues.stock_level`: empty (as the role), `view`, `use` or `manage`. The role stays the
ceiling, so the level at a venue is the lower of the two, on a shared device too. It is judged at
the venue of the record, not of the page.

A **transfer** has two venues. Seeing it needs one end. Sending, changing and cancelling need Use
at the sender; receiving needs Use at the receiver. The person may send to any open venue of the
group, so the chooser names them all: a name, and nothing else about it. A transfer names both ends.

## 6. Other doors

- **Access tokens and the connector**: the token's person is looked up on each request, limit too.
- **Shared devices**: only venues both the signed-in login and the person switched in have. A till
  PIN is not a login, so the login's limit holds.
- **Practice groups** are groups like any other. Tills, kiosks and screens are paired to a venue
  and are not people.
- **Live updates**: the socket checks the venue when it opens and once a minute after.
- **Schedules** run as the person who made them, with their limit at that moment. So do rules, and
  a report from the past only opens within it. A data link needs an owner or admin.
- **Notices** go only to people who have the venue.
- **Jobs** that work for the group run without a person and without a limit.

## 7. When a list changes

It holds from the next request: tokens, Pepper and pages already open included. A live socket ends
within a minute. A schedule's next run uses the new list. Past runs, files and chats made with more
venues stop opening.

## 8. How it is proved

`api/test/venue-sweep.test.mjs`. A group with two venues is filled, and a person limited to one:
- every route has an answer, and every answer a route; every tenant table a class;
- every open route is called with ids of the other venue and with none. No answer may hold an id
  or a piece of text that exists only in rows hidden from them, and no hidden row may change;
- open routes change no group-wide table that isn't named as an exception;
- no row they can see points at a hidden one.

## 9. What attacking the rule changed (26 Dec 2026)

Two reviewers, 24 confirmed findings. What each made part of the rule:

1. **Work done as a person outside their request** takes that person's limit by name
   (`runAs(limit, fn)`): report schedules, a report's print page, rules. It never takes the limit of
   whoever set it off. Anything signed in with no limit worked out is an error, not "every venue".
2. **A group-wide record is never worked out from a limited view.** Allergen checks and the next
   order, return or transfer number are worked out with the whole group in view (`wholeGroup(tx, fn)`)
   and only the outcome is stored; the answer to the person is still theirs.
3. **A row for every venue is read-only** to a limited person: not changed, switched, deleted or made.
4. **Rules made from a sentence** are not open to a limited person: a rule for every venue runs as
   its maker, and changing it would borrow their venues.
5. **A report goes to a team member only when it was run with no more venues than theirs.** Anyone
   else is left out, and the send says so.
6. **A transfer's other end** is the one exception to the id check (`to_venue_id`) and to the sweep.
7. **A chat's stamp** is the widest limit any of its messages was written under.
8. **A shared device with nobody switched in**, or a till PIN, shows only the device's own venue
   once anybody in the group is limited. Until then nothing changes.
9. **Figures read live from an outside account** (Loyverse, SendGrid, Square) and stored group
   totals (a loyalty member's visits and spend) are not open to a limited person.
10. **Inviting someone** asks which venues; there is no silent "every venue" in the form.
11. **The report cache** is kept apart by limit.
12. `NULLIF(..., '')` everywhere: Postgres leaves an ended setting as an empty text, not unset. The
    policies compare a word first (`venue_scope_word() <> 'some'`), which the planner takes as nearly
    always true: people with every venue keep today's query plans (measured).
13. **What every venue shares is read-only in the database too** (after the build, review round 1): an
    open route could still set the group's supplier price from a delivery. A write to a `shared` table
    is now an error, whatever the route says.
14. **Signed links already opened** (the live kitchen view and previews, 8 to 12 hours) run to their
    end after a list changes. The page they were opened from does not.

A limited person can still see every guest's name and contact details, as customers belong to the
whole group. Help says so.
