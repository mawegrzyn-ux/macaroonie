# Developers: the restaurant simulator measures load, and can run a busier night

- New for developers, nothing an operator sees. The first part of the simulator's S4 wave (load mode, on a local stack); the second part (the sampler of each process's CPU and memory, thresholds that fail a run, and every device of a venue behind one address) follows.
- Every run's report now has a `load` block: how long each kind of call took (the widget, the office, device events, device syncs, the kitchen screen, the card machine, pairing, online ordering, the reports) as p50, p95, p99 and the slowest, the 429s and server errors of each kind and of each minute, the events the server accepted per second at each venue and for the group (on average, and at the busiest 10 seconds), refused events by reason, conflicts per venue, and duplicate answers.
- The runner measures itself too: how far its own event loop fell behind, and how many guests or orders began more than 2 seconds late. A slow figure can then be told apart from a runner that could not keep up.
- `--arrivals-x 2` (or `load.arrivals_x` in a scenario) sends twice as many guests and orders to every venue. The plan changes, and the report gives its new fingerprint beside the usual one. The floors for orders placed grow with it; the floors for bookings do not, since the room is the same size.
- A chain scenario's `load.waves` starts its venues' services in waves a few minutes apart, as a group's restaurants fill up through an evening.
- A scenario can start from another one (`"extends": "friday-chain.json"`) and change only what it names.
- Scenarios without a `load` block run exactly as before, with the same plans.
- Tried on the three-venue chain for 3 minutes: at x1 every check passed, with no 429 or server error and the runner never more than 2 seconds late. At x2 the small venue's widget bookings filled its room before any walk-in came, so its check that at least one walk-in is seated failed; nothing else did. That floor under the multiplier was fixed in the third part: above x1 no venue has to seat a walk-in.
- No migration.
