---
estimate: 150 to 240 min
estimated: 2026-12-30T14:09Z
started: 2026-12-30T14:09Z
built: 2026-12-30T14:50Z
model: claude-opus-5-6
effort: medium
spec rounds: 0
review rounds: 1
findings: 23
---
# Digital signage, all five steps

Much quicker than thought: one renderer draws a board everywhere, so a new part was written once,
and the five steps shared one migration, one test file and one browser check. The estimate added up
five separate steps.

Two reviewers found 23 things. The worst was in the clearing of unused pictures: it asked only the
world it ran in, so a practice copy could take a picture off a real TV. The menu's own tests
(`nav-default`, `open-page`) were found failing only by the whole suite: a rename needs them run first.
