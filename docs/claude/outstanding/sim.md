# Outstanding: sim

What is not built, known limits and follow-ups in this area (`docs/claude/areas/sim.md`). A new item takes the next number after the highest in any file of this folder. Check the live code before calling anything pending. The later waves themselves (S2 to S5) are `docs/SIMULATOR.md` section 4, not repeated here.

**220. P0: `check-areas.mjs` scans `sim/`** *(left out of S1 on purpose, design section 2)*
- `node scripts/check-areas.mjs imports` does not read `sim/`: its code pattern covers the app's folders only. Until it does, `sim/test/boundary.test.mjs` is the only gate, and CI does not run it. P0 adds `sim/` to the script's scan with the same rule (its own files, the allowed `node:` built-ins, and `shared/` files public for their area or claimed by none; never core files), as its own small pull request named in the title (`scripts/check-areas.mjs` is a shared file). The `imports` key stays out of the sim area in `areas.json` until then.

**221. Guest contacts** *(left out of S1, design D11)*
- Widget guests give a name and a phone only: no email, so booking emails are queued and skip themselves, and no contacts are made. With emails, an address always at `sim.invalid` (never deliverable), and the email log checked against the bookings made (S3, with the simulated-tenant flag of 223 first, so nothing is ever sent).

**222. A clock the simulator controls** *(S2; core, then till and bookings)*
- The server's clock is real. Bookings go on the venue's next open day (the cutoff and slot rules follow the real clock) while sales land on today's trading day, so booked covers and till covers cannot be compared by date; kitchen times and table turns are real seconds. S2's server clock (offset and speed per simulated tenant, or per process: open question Q2) puts both on one day and lets days run back to back.

**223. A simulated-tenant flag** *(S2; core first, then each area that sends or counts)*
- Every run makes a tenant that background jobs, platform alerts and platform figures treat as real. `tenants.is_simulated`, set only by a platform admin, checked by emails, notices and pushes, platform alerts and figures, report schedules and Pepper usage (open question Q3: hidden or labelled on platform pages).

**224. Headless tokens** *(S2; core)*
- The simulator signs in with the test-mode bearer (`test:<sub>`) and a `platform_admins` row written with psql by `sim/scripts/local-api.sh`, and acts as owner through platform admin. A machine sign-in for deployed non-production environments, limited to simulated tenants, replaces all three; until then the simulator runs only on a local API (open question Q1: routes that treat a platform admin differently from an owner).

**225. A CI job** *(S2; infra)*
- `node --test sim/test/*.test.mjs` is not in CI, and no job runs a scenario. S2 adds the unit tests to the shared tests job and a job that runs the small scenario against a test-mode API on pull requests touching `sim/`, the device API or the widget, or nightly (open question Q5; S1's 5 minute run of the small scenario took 4 min 35 s in all, the 2 minute busy one 2 min 32 s, on a local API).

**226. The website widget sends `starts_at` with no time zone** *(bookings; found by reading the code in S1, 16 Dec 2026, not yet shown by a run)*
- `api/src/views/site/reservations_widget.eta` (about line 682) sends `starts_at` as the date, `T`, the slot time and `:00`, with no offset; its comment says the server converts to the venue's zone. The hold route in `api/src/routes/widgetApi.js` reads it with `new Date(body.starts_at)`, which takes the API process's zone (UTC on the server). So for a venue in British Summer Time, or any venue not on UTC, a guest's slot would be held an hour (or more) off. The simulator sends a full instant with `Z` (`zonedInstant()`) and does not show it. A fix belongs to the bookings area (the widget sends the venue's offset, or the route reads a naive time in the venue's zone); an S3 scenario should send the widget's naive time in summer to prove it and the fix.

**227. More actors and a second oracle** *(S3)*
- Left out of S1: online orders, the kiosk, integrated card and declines, loyalty, vouchers, deliveries, rota shifts, the hub trading offline, more than one venue; on the till modifiers, combos, discounts, charges, voids, refunds, transfers and split bills (priced with `shared/pos/pricing.js`, which also answers open question Q6 on device prices being trusted). A second oracle: replay the server's events with `applyEvent()` and `dayFigures()` and compare with its stored state. Scenarios: quiet Monday, Friday rush, a big party on a combination, declines, a till offline. `s1-busy.json` fills every table from the widget, so its 12 walk-ins are all turned away (no free table; the run of 16 Dec 2026): a busy scenario that still seats walk-ins is for the library.

**228. The socket check counts highs only** *(S1 limit, design D13)*
- A5 checks that each device's socket heard a `pos.seq` at least as high as the highest the simulator was given and equal to `/pos-api/sync`'s final one. It does not check that every number in between was heard (one POST broadcasts once and messages can arrive out of order, so gaps are normal); a missed broadcast in the middle of a run goes unseen unless it was the last.

**229. A repo of its own** *(not a wave; only if a reason appears)*
- The simulator imports six `shared/` files (`pos/ids.js`, `pos/pricing.js`, `pos/numbers.js`, `menuSave.js`, `localInfo.js`, `orderPricing.js`) and what they import, all inside `shared/` with no npm package (`boundary.test.mjs` checks it). A move to its own repo would vendor or publish those, and the boundary test's `areas.json` rule would go with them.

**230. A run repeats its plan, not its outcome** *(S1 limit, design D6 and risks)*
- The plan (guests, dishes, times, tenders) is the same for a seed, but which guest wins a slot when two book at once, and which table the server picks, vary by a few milliseconds. A failure is reported with its seed, run id and the ids involved, and may take a few runs to show again. A replay mode that sends the recorded requests in their recorded order is not built. A8's three passing runs in a row of each scenario were done in part in S1: the small scenario passed three times (the first before the last change to the guests' retry) and the busy one once; repeating them belongs with the CI job (225).
