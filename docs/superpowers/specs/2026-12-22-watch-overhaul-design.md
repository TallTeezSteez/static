# Watch overhaul: bigger video, folding menu, slide-out queue

**Asked for:** a left menu that folds, video as big as possible, the queue sliding out on the right, and a Watch page that flows, shows content clearly and makes new videos easy to get.

- **Menu** folds to icons. Remembered per device (localStorage), Ctrl+B.
- **Player** comes first on the page and is as wide as the window, shrinking only so its one-line bar still fits. Fill (T) puts the whole page in full screen, not just the video, so the queue and buttons keep working.
- **Queue** pushes the video over on a wide window (never covers it) and is a drawer on narrow ones.
- **Scrolling past the player** docks it in the corner (wide windows). It is the same iframe moved with CSS: rebuilding it would restart the video. Closing the player goes back to where he was on the page.
- **Watch** has a sticky bar: For you, New, each shelf, and Get new videos. New videos that arrive in the background show as a count on New; they no longer reshuffle the page.
- **New** is plain newest first (`/api/picks?sort=new`) and doesn't count as passing a video over.
