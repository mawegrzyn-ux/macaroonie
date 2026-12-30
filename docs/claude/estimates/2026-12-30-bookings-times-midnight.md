---
estimate: none
started: 2026-12-30T16:50Z
built: 2026-12-30T17:43Z
model: claude-opus-5-6
effort: xhigh
---
# Booking times that run up to midnight, and a time limit on every query

A hot patch, so no estimate was made first. Finding it was the work: the owner's list of what the server was doing named the query, and a test database showed which days it never ended on. The fix is a few lines; most of the time went on comparing the old and the new function over 1,248 days.
