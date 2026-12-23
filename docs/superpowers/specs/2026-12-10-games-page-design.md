# Games page: design

Approved by the owner, Dec 10, 2026 ("go").

- **Why:** he wants one place for video game news and a view of what's coming out on PC, Xbox and PlayStation.
- **What:** a sixth tab, Games. Top: Coming soon (list or calendar). Below: news by platform. One platform filter (All, PC, Xbox, PlayStation) drives both and is remembered on the device.
- **Goals:** release dates for his three platforms for the next year or so; big games by default with a "Big games / All games" choice (it was a "Show everything" switch until Dec 23; the owner couldn't tell what it did); gaming news that includes Xbox and PlayStation, not only PC.
- **Not doing:** wishlists, reminders, prices, Switch or phone games, reviews.
- **Failure looks like:** the list is mostly shovelware; dates are a day off; it needs a new account or a paid plan.
- **Constraints:** free tiers only; no new keys; nothing existing in the database is changed.

## Approaches

1. **IGDB for dates, RSS for news (picked).** IGDB is free and signs in with the Twitch keys the Live tab already has. News reuses the Paper's feed reader. One new table.
2. RAWG for dates. Also free, but needs a new key and its "anticipated" signal is weaker.
3. Scrape a release-calendar site. No key, but breaks whenever the site changes.

## Decided

- PC gaming news moves from the Paper to Games. Port watch and Leaks stay in the Paper.
- "Big" means at least 10 people on IGDB are waiting for the game (`BIG_HYPES`). Only games with at least one are fetched at all.
- Release days are stored as calendar days (UTC) so a date never slides by a time zone.
- Loose dates ("Q1 2027") are listed under "Date not locked in", not on a calendar day.
- Release dates refresh with the daily job, and when the page opens after 12 hours. If IGDB fails, the last good list stays and the page says why.
- New table `releases` (one row per game and day). New starter feeds (version 3) for Xbox, PlayStation and all-platform news.

## Added the same day (the owner: "not seeing photos")

- An article that arrives without a picture gets its page's link-preview picture (newest 4 per feed, once).
- Each Paper and Games section leads with the newest story that has a picture.
- Google News search stories have no picture to fetch and their "summary" only repeats the headline, so the summary is dropped.

## Left to the builder

Styles, exact wording, and the calendar's phone layout (counts per day; tap a day for its list).
