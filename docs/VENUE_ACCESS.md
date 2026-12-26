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
| parent | rows whose parent row they can see (an order's lines, a count's lines) |
| scope | something made from data and kept (a report run and its file, a chat, a deck): only when it was made under a limit no wider than theirs now. The row stamps the limit it was made under by itself |
| group | everything: it belongs to the whole group |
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
- **The exceptions** are what a day's work at a venue makes: a guest's record when a booking is
  taken or put right, and a person's own things (pins, notices, chats, their own reports).

Staff on the rota and in Cash-up belong to a venue, so only the person's venues' staff show.

## 5. Stock levels per venue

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
