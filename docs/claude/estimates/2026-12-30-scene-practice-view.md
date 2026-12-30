---
estimate: 45 to 70 min
estimated: 2026-12-30T23:27Z
started: 2026-12-30T23:17Z
built: 2026-12-30T23:59Z
model: claude-opus-5-6
effort: medium
---
# Practice view on the Live restaurant page, and a practice layout used at the live venue

- Within the estimate, with #826's merge and deploy in the same stretch.
- Quicker: the copying, the ids that tell a copy from the real one and the floor plan's earlier versions were there already, so using a layout at the live venue was one service function.
- Slower: the browser check. The 3D picture is drawn in software here, and two of them at once took longer than one after the other. With `HARNESS_CHROME_ARGS='--disable-3d-apis'` the parts that don't look at the picture ran in a third of the time.
