---
estimate: 60 to 85 min
estimated: 2027-01-01T20:24Z
started: 2027-01-01T20:19Z
built: 2027-01-01T20:42Z
model: claude-opus-5-6
effort: low
spec rounds: 0
review rounds: 1
findings: 7
---
# Deliveroo and Just Eat orders, step 2: sales by channel, stock, reports, the Online orders page

The review's worst finding was the same kind as step 1's: "not answered counts nowhere" held in sales by channel
but not in food cost, where a line with no dish is food. Follow a new rule into every reader before the review does.
Two test runs on one database gave failures that weren't real and cost a rerun: one database for each run.
