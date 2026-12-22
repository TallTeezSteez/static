# Library: design

Asked for by the owner, Dec 22, 2026 ("optimize my library, keep it where it's at"; save, favorite, watch later, playlists from a dropdown).

- **Why:** saved videos were hard to use. Watch Later was one row, nothing could be taken off it, and there was no way to keep a video for good.
- **What:** a Save button on every video and in the player opens a dropdown: Watch Later, Favorites, his playlists, New playlist. The Library shows each as a row or tile, and any of them opens as a full page with Play all and Shuffle.
- **Rules:** Watch Later empties itself as videos are watched. Favorites and playlists keep a video until he takes it off. Saving doesn't change the picks; thumbs still do that.
- **Not doing:** copying YouTube's own playlists in, sharing a playlist with someone, folders.
- **Failure looks like:** a saved video disappears by itself; saving takes more than two taps.

## Approaches

1. **One row per list in the existing `kv` table (picked).** The row holds the name and the video ids in order. No table changes, each person's lists are separate by themselves, and lists are small (500 videos at most).
2. New `playlists` and `playlist_videos` tables. The textbook shape, but a database change for no gain at this size.
3. Keep lists in the browser. They would not follow him from PC to phone.

## Decided

- Favorites is a list with a fixed id, so it shares all the playlist code. New favorites go first; new playlist videos go last.
- The nightly clean-up never deletes a video that is on a list.
- The clock stays on the cards as the one-tap way to Watch Later.
