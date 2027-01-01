---
estimate: 60 to 85 min
estimated: 2027-01-01T17:30Z
started: 2027-01-01T17:21Z
built: 2027-01-01T18:00Z
model: claude-opus-5-6
effort: low
spec rounds: 0
review rounds: 1
findings: 13
---
# Deliveroo and Just Eat orders from another tool: the address, the stored orders and Cash-up

**Spec revised after build**: the review found that a day only partly known was treated as whole (refunds not
sent, an unread order forgotten by the next copy, orders that came with another day's report). The rule is now
one sentence, a figure is known only when all of it came in, and it should have been written down first.
The cross-tenant sweep took 13 minutes beside other runs: start it early, in the background.
