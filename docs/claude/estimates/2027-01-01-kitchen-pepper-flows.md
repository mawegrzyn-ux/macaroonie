---
estimate: 60 to 90 min
estimated: 2027-01-01T08:28Z
started: 2027-01-01T08:23Z
built: 2027-01-01T08:55Z
model: claude-opus-5-6
effort: xhigh
spec rounds: 0
review rounds: 1
findings: 12
---
# Pepper changes the kitchen flow

Quicker than thought to a first version: the routes were all there, and the designer's own words moved to `shared/`.
Most of the time went into what the card says. The one review found twelve faults, eleven of them important, and nearly
all read as "No dish goes another way" while the kitchen did something else: another venue on the same shared flow, the
draft menu in place of the live one, a dish typed in by hand, a station no screen shows. **Spec revised after build**:
the fix compares the ways themselves at every venue that uses the flow, and puts the whole card in its stamp. A test
over random flows, checked dish by dish against the kitchen's own rule, would have found most of them at the start.
