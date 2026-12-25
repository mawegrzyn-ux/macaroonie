# Outstanding: the live restaurant

What is not built, known limits and follow-ups in this area (`docs/claude/areas/scene.md`). A new item takes the next number after the highest in any file of this folder. Check the live code before calling anything pending. The steps of the full build are `docs/RESTAURANT_SCENE.md` section 7, not repeated here.

**776. The prototype's limits** *(25 Dec 2026)*
- No menu link: the page opens by its address, `/live-restaurant`.
- Screens go on the plan's places by kind and order, not by choice. A venue with more screens than places has the rest only in the list.
- Tills and kiosks show their name and whether they are on, not their screens: two tills in one browser share one store (design section 6).
- Table and online orders have no guest. The staff and cooks stand for nobody in particular.
- Orders are asked for every 3 seconds and boards every 30, with no socket. At most 12 menu screens are drawn. An office with several of these pages open behind one address counts towards the 200 requests a minute.
- The kitchen link lasts 12 hours; a page left open longer needs a reload.
- Seen from one corner only, so a screen facing the other way shows its back.

**777. Real floor plans need a home** *(25 Dec 2026, the owner to decide)*
- The code repository is public, so no real plan is in it. Until a venue's plan is stored in Macaroonie (step 1 of the design), each person opens the file in their own browser.
