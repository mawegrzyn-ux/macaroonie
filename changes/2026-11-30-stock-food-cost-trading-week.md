# Stock: this week's food cost and the Overview's Stock tile follow the trading day

- The Overview's **Stock** tile and the food cost week (when no week is picked) now take this week from the venue's trading day: its till's day start, 04:00 when it has none, in its own time zone. Between midnight and the day start on a Monday it is still last week, because that night's sales and waste belong to Sunday's trading day; before, the tile showed the new, empty week from midnight. Each venue goes by its own day start and time zone.
- Pepper's answers about usage from sales ("how much chicken did we sell through this week?") cover the last days up to the venue's trading day today, as its waste answers already did, so a question asked after midnight no longer loses a day of sales.
- No migration.
