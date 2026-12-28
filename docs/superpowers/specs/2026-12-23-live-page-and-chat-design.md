# Live page and chat

**Asked for:** make it easy to see who's live, what's live, and whether it's on YouTube or Twitch. Make chat pop out while watching a live stream.

- **Two groups**, YouTube and Twitch, each with its logo, one color (red, purple) and a count. The same color is on the badge of every picture, the filter and the player bar. A filter shows all or just one, remembered per device.
- **Cards lead with who:** the channel name is the headline, then the stream's title, game, viewers and when it started.
- **Shows that are on** get a Watch button that plays here.
- **Chat** slides out on the right like the queue (C) and is remembered as open or closed per device. On an upright phone it fills the space under the video, and only opens when asked.
- **Its own window** is a button in the chat header. That window is Twitch's or YouTube's own page, so typing works with the usual sign-in even if the browser blocks sign-ins inside other sites.
- **YouTube on phones:** YouTube doesn't allow its chat inside other sites there, so the panel says so and links out.

**Not chosen:** one mixed list sorted by viewers (hides the platform again), and only a separate window for chat (covers the video, and phones don't have windows).

## Regular shows (redone the same day)

**Asked for:** The owner didn't like how "This week's shows" looked. It listed every airing, so a weekday show took five identical rows.

One card per show: a picture (its live stream's, or its channel's newest video), when it's next on, and the seven days with the ones it airs on filled in. Clicking plays it here when it's live and opens its page when it isn't. Scheduled streams use the same card. A seven-column calendar was the other choice; with a few shows it would be mostly empty and doesn't fit a phone.

**Profile pictures** (asked for the same day: it's what the owner looks for next to a name) sit beside every name on Live. They come from Twitch and YouTube, are looked up once a week per channel and kept in the `live:faces` row. A channel without one shows its first letter.

## Full screen with see-through chat (same day)

**Asked for:** one full screen, no black bars, nothing on it but the video and a translucent chat. There were two buttons: Twitch's own, which can't bring chat along, and Static's, which shrank the video to make room for chat.

- **One button**, Full screen (F, and T still works). On a computer the players' own buttons are switched off. Phones keep them, since those also turn the picture sideways.
- **Everything hides** until the mouse moves: the bar, the chat's header and the cursor. The video is another site's page, so a clear layer notices the mouse and then gets out of the way for the video's own controls (`useQuiet`).
- **Chat** is still the real Twitch or YouTube chat, so typing works. Its dark background is blended away. Under the mouse it turns solid, because Twitch says it may turn typing off in a covered chat.
- **Black bars:** a screen a little taller or wider than the video (3:2 to 2:1) trims the video's edges while the mouse is still. Other shapes keep their bars, since filling them would cut off too much.

**Not chosen:** drawing our own chat from Twitch's message feed. It would look the same but be read-only and Twitch-only. Fading the whole chat was simpler but fades the words too.

Twitch's embed rules say nothing should cover its player. Chat on top does, so a change on their side could break this; chat beside the video is unaffected.
