# Taste quiz

The owner asked for "a setting or a test or a quiz" in Settings that tunes Static to whoever is watching. The point is finding
new videos that catch the eye without hitting refresh.

## What it asks (Settings > Taste quiz, also from Customize)

1. **Topics:** thumbs up what you love, thumbs down what you never want. Covers the shelves someone has plus 15 more
   (`EXTRA_SHELVES`). Any of those that gets an answer becomes a shelf; a thumbs down adds it switched off, so its videos can be recognized and kept out.
2. **Habits:** known or new channels (the existing `mixNew`), length, and how new.
3. **Real videos:** up to 12 from the catalog. Yes and No are ordinary thumbs (`up` / `down`). Skipped when the catalog is empty.

Each round saves when it's left, so stopping early keeps what's done.

## What the answers do

- Loved topic: +1.5 to a video's score, and one search a day of its own.
- Never: the existing `hiddenTopics` (no shelf, no picks, no searches).
- Length: +0.9 inside the range, -0.6 outside. "Any" keeps the old rule.
- How new: a video is worth half as much every 4, 10 or 30 days.
- Thumbs anywhere in the app now count for the topic as well as the channel, gently until there are a few of them.
- New shelves fill right away: from the catalog, then with at most 12 searches from the shared daily allowance.

Answers live in the person's own settings (`taste`), so no table changes and nobody affects anyone else.

## Considered

- Only asking about topics: quick, but says nothing about which videos appeal.
- Only rating videos: learns slowly and can't discover topics that aren't in the catalog yet.
