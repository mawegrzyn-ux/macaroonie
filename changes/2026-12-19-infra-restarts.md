# Deploys no longer take the API down, and its workers stop cleanly

- A deploy now reloads the API one worker at a time: each new worker starts and says it is ready before its old one stops, so the API keeps answering through a deploy. Before, both workers were killed and nothing answered for about 4 seconds on every deploy.
- Tills, kitchen screens, kiosks, menu screens and the office's live pages are told the server is restarting (close code 1012) and reconnect to the other worker within a few seconds, instead of losing their connection when a worker was killed.
- Each API worker's memory is capped (a 768 MB heap, 816 MB limit) so it tidies up sooner while the biggest spreadsheet imports still fit (a worker that runs out of heap stops at once, not gently); PM2 replaces a worker only past 1,000 MB, and does it the same gentle way as a deploy.
- The first deploy with this change takes the new settings at once; its old workers still stop the old way, so devices drop once and reconnect.
- The server starts the API after a reboot as well: every path PM2 is given is absolute, and the deploy saves PM2's settings only after the API is answering with every worker online. A failed deploy shows PM2's own log too.
- While a worker stops, a request that reaches it is answered as usual (it was answered 503) and its kept-open connections close within about a second, so a deploy's stop no longer runs out its 8 seconds.
- Reports kept for a minute are now bounded by rows: a big file's result is no longer kept in memory.
- The server gets 2 GB of swap: the deploy makes a swap file once (when the server has none and its disk has room), keeps it across reboots and has the kernel use it only when memory runs short, so a deploy's builds, a report PDF and the API together no longer risk the out-of-memory killer on the 3.8 GB box. A new server set up with `setup.sh` gets the same.
- No migration.
