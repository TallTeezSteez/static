# Static

Static brings videos, live streams, sports scores and a daily paper together in one place.

- Browse recommendations and filter by length.
- Catch up on new uploads from channels you follow.
- Resume a video or save it to a playlist.
- Find live channels and follow chat in full screen.

![Static with sample data](docs/showcase/1.jpg)

## Features

- **Watch:** a wall of recommended videos that keeps loading as you scroll, with Shuffle (R) for a different set a filter by length, and a slider for how big the videos are. Anything half-watched is in the Library under Continue watching. The bar at the top opens New (newest first) or any one shelf as an endless list, and Get new videos checks for more. No Shorts, nothing already seen. Learns from thumbs.
- **Subscriptions:** everything the channels you're subscribed to put out, newest first, and the channels themselves with a page each. Give it your YouTube @handle once (subscriptions set to public) and the list is matched every day, or import a Google Takeout file.
- **Player:** takes the whole window. The queue slides out on the right (Q), F goes full screen with only the video showing until the mouse moves, and scrolling away shrinks the video into the corner. Comments & description (C) drops down the full description, comments and replies under a video. The left menu folds to icons (Ctrl+B).
- **Search:** the bar at the top searches YouTube and Twitch and plays it here. Whoever is live comes first (the channels you follow ahead of the rest), then Twitch channels by that name, then videos. Sort by relevance, newest or views, and narrow by upload date or length. About 100 searches a day are free, shared with the daily gather.
- **Library:** Watch Later, Favorites and playlists. The bookmark on any video opens a list of places to save it. Each list plays through or shuffles, and sits in the left menu for one click.
- **Live:** who's live, grouped and colored by YouTube and Twitch with a filter for either and each streamer's profile picture, plus a card per regular show with when it's next on. Chat slides out beside a live video (C), sits see-through on top of it in full screen, or opens in its own window.
- **Sports:** a tab each for football, baseball, NHL, soccer and basketball (switch any off in Settings > Sports), with live scores from ESPN's free feed. Football keeps red-zone games lit up and one click to the game on YouTube. Each favorite team gets a page: record, games, news and videos.
- **Paper:** a daily front page from RSS feeds, with videos mixed in and the weather.
- **Reader:** every article from every feed, by feed, with unread counts, saved stories, and a box to add a feed from a site or feed link.
- **Games:** what's coming out on PC, Xbox and PlayStation (list or calendar, from IGDB on the Twitch keys) and gaming news by platform.
- **Taste quiz:** Settings > Taste quiz asks what you love and never want, how you like to watch, then shows real videos to say yes or no to. The picks and the daily searches follow the answers. Each person has their own.
- **Customize and People:** switch pages, shelves and paper sections on or off. The owner can send a one-time invite link that gives someone their own Static, with separate picks, history and settings.

## How it's put together

- Next.js on Vercel. One page (`app/page.tsx`) and one API route (`app/api/[...path]/route.ts`) that hands every request to `lib/api.ts`.
- All logic is in `lib/`. Postgres through `DATABASE_URL` (Neon, added from Vercel's Storage tab).
- The look is the shared `theme/` folder (copy of the `theme/` folder in `TallTeezSteez/app-team`). Follow `theme/README.md`: no hand-written colors.
- The YouTube key and Twitch keys are pasted into Settings and kept in the database, never in this repo.
- Each invited person has their own copy of the tables in a Postgres schema (`lib/people.ts`). Routes just use `c.db`; it already points at the right person.
- A daily job (`vercel.json`, 4 AM Mountain) pulls new videos and articles. Opening the app after a few hours away does the same.

## Working on it

```
npm install
npm test          # needs a local Postgres: TEST_DATABASE_URL, default postgres://postgres@127.0.0.1:5433/static_test
npm run build
DATABASE_URL=... npx tsx scripts/seed-dev.ts   # made-up data for a look-through (wipes that database)
DATABASE_URL=... npm run dev
```

Design: `docs/superpowers/specs/`. Build plan: `docs/superpowers/plans/`.
Changes go in through a pull request that Claude opens and merges after the Vercel check passes.

MIT license, see [LICENSE](LICENSE).
