---
name: macaroonie-browser-check
description: Check a Macaroonie admin, phone or device page in a real browser - start the harness (API with the test sign-in, the admin's Vite server with a stand-in Auth0, a seeded database of its own), drive it with Playwright at 1280, 1015 and 390 px, and take screenshots. Use after changing any screen in admin/, the phone pages (/mobile), the device apps in pos/ or the menu screen player, before calling a UI change done, or when asked for screenshots of the app.
---

# Browser check

The harness is the scripts beside this file, built on the API's test support files. The traps
are in `docs/claude/areas/infra.md` (search for "Browser checks"); read them once per session.

Each Bash call is a new shell, so put `HARNESS_DIR` on every command, as below. The ports
`start.sh` used are saved in `$HARNESS_DIR/ports.env`, and `stop.sh` and the check read them
from there.

## 1. Start the harness

```bash
HARNESS_DIR=<scratchpad>/h1 HARNESS_DB=h1ui \
  .claude/skills/macaroonie-browser-check/scripts/start.sh [seed.mjs]
```

What `start.sh` does:
- It refuses a deployed checkout and exits 2 (`scripts/refuse-deployed.sh`, `infra.md`): the
  harness empties its database, so it never runs on the server.
- It starts Postgres and Redis if they are down.
- It makes and migrates `macaroonie_test_h1ui` with `scripts/test-env.sh`, and saves its
  environment to `$HARNESS_DIR/env.sh`.
- It writes a Vite config that merges `admin/vite.config.js` and swaps `@auth0/auth0-react`
  for `auth0-stand-in.jsx`. The stand-in signs in as `localStorage.harness_sub`, and the API's
  test stub takes the token `test:<sub>`. `localStorage.harness_org` (with `harness_sid`) is the
  organisation picked on Auth0's login screen, for `TenantGate`'s login organisation.
- It runs the seed. The default, `seed-basic.mjs`, gives tenants A and B and fills A with
  every area's fixtures. The seed's last JSON line is kept in `$HARNESS_DIR/seed.json`.
- It starts the API with the test sign-in on `API_PORT` (3049) and Vite on `ADMIN_PORT` (5219).
  The API listens on `127.0.0.1` only (`HOST`), so nobody else on the network can sign in with
  `test:<sub>`: reach it at `http://127.0.0.1:<API_PORT>`, not the computer's other addresses.
- Run again, it first stops this harness's own API and Vite. So running it again reseeds, and
  loads `api/src` edits (the API has no watch mode).
- It refuses a port another process holds, and fails if its API or Vite exits on start. When
  another check is running, set other ports: `API_PORT=3061 ADMIN_PORT=5261`.

Set `HARNESS_REPO=<worktree>` (an absolute path) to serve a worktree rather than this checkout.
Link the worktree's `api/` and `admin/` `node_modules` first, as in macaroonie-test-db; the
script stops if they are missing.

For data of the check's own, copy `seed-basic.mjs` to the scratchpad. Make the rows through
the API, as the pages would (`as(A.owner, ids.a).post(...)`), and print the ids the check needs
as the last line. Use direct SQL (`sql`) only for what the API can't do, such as back-dating a
row.

## 2. Write and run the check

Copy `scripts/check-template.mjs` to `<scratchpad>/h1/check.mjs` and fill it in. It gives:
- `page(width, { sub, height, scale, mobile })`: signed in, with a fresh `x-forwarded-for` on
  `/api/` calls, and it records console errors, page errors and failed API calls. `mobile`
  gives a phone, with touch, for the `/mobile` pages;
- `noSideScroll(p)` (design rule 8) and `smallTargets(p)` (rule 1, 48 px);
- `shot(p, name)`, `text(locator)` and `settle(p)`.

Run it with `HARNESS_DIR=<scratchpad>/h1 node <scratchpad>/h1/check.mjs [part]`. Every check
should:
- run at **1280 and 1015 px**, and at **390 px with touch** for the phone pages (`/mobile`);
- assert what the user would see, the figures from the API's own answer, and no side scroll;
- report every console error and every failed request (the template prints them; Google
  Fonts and the favicon are left out);
- for a page that changes data, check that the change landed (reload, or ask the API), with a
  reseed before each run (`start.sh` again, which restarts this harness).

**Screenshots:** use `scale: 1` for your own look, and `scale: 2` for screenshots a person will
see. Look at each one (Read the PNG) before calling the page done: a check that passes on an
empty or broken page proves nothing.

### Ready-made checks

- **Menu screen previews and the Store status block:** start the harness with
  `scripts/seed-screen-previews.mjs`, then run `scripts/check-screen-previews.mjs [part]` (add
  `HARNESS_SHOTS=<folder>` for the screenshots). It compares every place the block is drawn
  with Store tech > Tech board for the same venue: Board designer's cards, a playlist's and a
  wall's preview, the designer for an owner and for a Screens-only role, the save that stamps a
  block, and the player, a board coming on in a playlist included. It also checks that the Order
  status block's Example tag covers neither column title. Its `stamp` and `prepared` parts
  change data: run `start.sh` again before running either a second time.

## 3. Stop it

```bash
HARNESS_DIR=<scratchpad>/h1 .claude/skills/macaroonie-browser-check/scripts/stop.sh
```

Stop it before running API tests on the harness's own database (the same `HARNESS_DB`
name): its background jobs write there while the cross-tenant sweep compares checksums. API
tests on a test-env name of their own can run beside it.

## Other apps

- **Device apps** (`pos/`: till, kitchen screen, kiosk): serve `pos/` with its own Vite config
  merged the same way, behind the same API. A device signs in by pairing:
  `linkDevice(client, venueId, { kind })` in `api/test/support/devices.mjs` pairs one in a
  seed.
- **The menu screen player** (`screen/`): the API serves it only on the `screens.` host of
  `PUBLIC_ROOT_DOMAIN` (macaroonie.com by default).
  1. Pass `HARNESS_CHROME_ARGS='--host-resolver-rules=MAP screens.macaroonie.com 127.0.0.1 --proxy-server=direct:// --proxy-bypass-list=*'`
     to the check. `--no-proxy-server` is not enough: with it the player's WebSocket still goes through the session's
     proxy and fails.
  2. Pair a screen through the API.
  3. Open `http://screens.macaroonie.com:<API_PORT>/` with its code.
  4. Leave only "The Cross-Origin-Opener-Policy header has been ignored" out of the console
     errors (`screens.md`).
- **Pepper:**
  1. Start a stand-in model that answers `/v1/messages` with `streamEvents()` from
     `api/test/support/fake-claude.mjs`.
  2. Run `start.sh` with both `ANTHROPIC_BASE_URL=http://127.0.0.1:<port>` and
     `ANTHROPIC_API_KEY=sk-ant-test`. The seed empties `platform_secrets` and `test-env.sh` sets
     no key, so without one Pepper answers 503.
  3. Never call a real model from a check.

## Traps that cost time before (detail in `infra.md`)

- `innerText` follows CSS `text-transform`, so use `textContent`. Sibling blocks join with no
  space between them, so match parts, not a sentence.
- A query answered from the cache sends no request, so pick a choice not used in the last
  30 s when you wait for a request.
- Read a position and tap in one step, after scrolling has settled.
- A fixed element has a null `offsetParent`, so use `getClientRects().length` to test whether
  it shows.
- Fixture bookings have random times at every seed, so follow the API's answer, not numbers
  written down from one run.
- After midnight the trading day is still yesterday until `day_starts_at` (04:00), so ask the
  API for its `today`.
- Never edit a source file while a mutation runner is working on it.
- Live updates (`/ws`) reach the admin in the harness (13 Dec 2026): its Vite config proxies
  `/ws` to the API, and the staff socket checks its token with `verifyAccessToken()`, which the
  test stub answers for `test:<sub>`. The Timeline's socket (`topic=bookings`) needs Bookings at
  View and the orders board's (`topic=orders`) Online orders at View (platform admins aside); a
  person without it gets one socket closed with 4003, which the page doesn't retry. To
  check a live change, open the page in two browser contexts and wait for the change in the
  other without a reload; Playwright's `page.on('websocket')` sees the socket and its close.
