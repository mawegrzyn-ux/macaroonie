# Deploys no longer take the API down, and its workers stop cleanly

- A deploy now reloads the API one worker at a time: each new worker starts and says it is ready before its old one stops, so the API keeps answering through a deploy. Before, both workers were killed and nothing answered for about 4 seconds on every deploy.
- Tills, kitchen screens, kiosks, menu screens and the office's live pages are told the server is restarting (close code 1012) and reconnect to the other worker within a few seconds, instead of losing their connection when a worker was killed.
- Each API worker's memory is capped (a 320 MB heap, 368 MB limit) so it tidies up sooner; PM2 replaces a worker only past 640 MB, and does it the same gentle way as a deploy.
- The first deploy with this change takes the new settings at once; its old workers still stop the old way, so devices drop once and reconnect.
- No migration.
