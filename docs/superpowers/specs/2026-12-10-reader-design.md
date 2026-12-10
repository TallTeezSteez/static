# Reader: design

Approved by Wyatt in chat, Dec 10, 2026 ("yes for your pick for rss", then "make it tablet and phone friendly").

- **Why:** the Paper shows a few top stories per section. He wants a real RSS reader too: everything, by feed.
- **What:** a Reader tab. Feed list with unread counts (All feeds, Saved, then feeds by section), article list newest first, Unread only switch, Mark all read, save, and an add-feed box that takes a feed link or a plain site address.
- **Not doing:** reading the full article inside the app (it opens the site), folders, import/export.
- **Approaches:** (1) new tab on the Paper's own feeds and articles tables (picked: no new tables, one set of feeds for Paper, Games and Reader); (2) turn the Paper into the reader (loses the short front page); (3) a separate reader app (second place to keep feeds).
- **Decided:** a "Reader only" section for feeds that should not print in the Paper; articles keep the existing 14-day life (saved ones stay); below 1100px wide the feed list becomes a dropdown so tablets and phones get full-width stories; on phones the bottom bar shows icons only, since seven tabs don't fit with a label.
- **Database:** no changes.
