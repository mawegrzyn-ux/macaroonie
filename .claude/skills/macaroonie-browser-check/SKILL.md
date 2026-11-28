---
name: macaroonie-browser-check
description: Check a Macaroonie admin, phone or device page in a real browser - start the harness (API with the test sign-in, the admin's Vite server with a stand-in Auth0, a seeded database of its own), drive it with Playwright at 1280, 1015 and 390 px, and take screenshots. Use after changing any screen in admin/, the phone pages (/mobile), the device apps in pos/ or the menu screen player, before calling a UI change done, or when asked for screenshots of the app.
---

# Browser check

There is no harness in the repo's app code. It is built from the test support files, and the
scripts beside this file do that. The traps are in `docs/claude/areas/infra.md` (search for
"Browser checks"); read them once per session.

## 1. Start the harness

```bash
export HARNESS_DIR=<scratchpad>/h1                   # a folder of its own per check
HARNESS_DB=h1ui .claude/skills/macaroonie-browser-check/scripts/start.sh [seed.mjs]
```

What `start.sh` does:
- It starts Postgres and Redis if they are down.
- It makes and migrates `macaroonie_test_h1ui` with `scripts/test-env.sh`, and saves its
  environment to `$HARNESS_DIR/env.sh`.
- It writes a Vite config that merges `admin/vite.config.js` and swaps `@auth0/auth0-react`
  for `auth0-stand-in.jsx`. The stand-in signs in as `localStorage.harness_sub`, and the API's
  test stub takes the token `test:<sub>`.
- It runs the seed. The default, `seed-basic.mjs`, gives tenants A and B and fills A with
  every area's fixtures. The seed's last JSON line is kept in `$HARNESS_DIR/seed.json`.
- It starts the API with the test sign-in on `API_PORT` (3049) and Vite on `ADMIN_PORT` (5219).

Set `HARNESS_REPO=<worktree>` to serve a worktree rather than this checkout. Set other ports
when another check is running: `--strictPort` makes a clash fail loudly rather than serve
someone else's build.

For data of the check's own, copy `seed-basic.mjs` to the scratchpad. Make the rows through
the API, as the pages would (`as(A.owner, ids.a).post(...)`), and print the ids the check needs
as the last line. Use direct SQL (`sql`) only for what the API can't do, such as back-dating a
row.

## 2. Write and run the check

Copy `scripts/check-template.mjs` to `$HARNESS_DIR/check.mjs` and fill it in. It gives:
- `page(width, { sub, height, scale })`: signed in, with a fresh `x-forwarded-for` on `/api/`
  calls, and it records console errors, page errors and failed API calls;
- `noSideScroll(p)` (design rule 8) and `smallTargets(p)` (rule 1, 48 px);
- `shot(p, name)`, `text(locator)` and `settle(p)`.

Run it with `node "$HARNESS_DIR/check.mjs" [part]`. Every check should:
- run at **1280 and 1015 px**, and at **390 px with touch** for the phone pages (`/mobile`);
- assert what the user would see, the figures from the API's own answer, and no side scroll;
- report every console or API error (the template prints them);
- for a page that changes data, check that the change landed (reload, or ask the API), with a
  reseed before each run (`start.sh` again).

**Screenshots:** use `scale: 1` for your own look, and `scale: 2` for screenshots a person will
see. Look at each one (Read the PNG) before calling the page done: a check that passes on an
empty or broken page proves nothing.

## 3. Stop it

```bash
HARNESS_DIR=<scratchpad>/h1 .claude/skills/macaroonie-browser-check/scripts/stop.sh
```

Stop it before running API tests on the same computer: its background jobs write to the
database while the cross-tenant sweep compares checksums.

## Other apps

- **Device apps** (`pos/`: till, kitchen screen, kiosk): serve `pos/` with its own Vite config
  merged the same way, behind the same API. A device signs in by pairing:
  `linkDevice(client, venueId, { kind })` in `api/test/support/devices.mjs` pairs one in a
  seed.
- **The menu screen player** (`screen/`): plain files served by the API. Pair a screen through
  the API, then open the player's address with its code.
- **Pepper:** start a stand-in model that answers `/v1/messages` with `streamEvents()` from
  `api/test/support/fake-claude.mjs`, and run the API with `ANTHROPIC_BASE_URL` pointing at it.
  Never call a real model from a check.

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
