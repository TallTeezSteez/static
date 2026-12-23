# Comments and description under a video: design

Asked for by the owner, Dec 23, 2026 ("is there a button to... show comments or anything below it", "like a show more with a drop down that will have like comments and descriptions").

- **What:** a "Comments & description" button in the player's bar (C). It drops down the full description and the comments, top ones first, with replies, below the video.
- **Not doing:** writing or liking comments, which needs a Google sign-in. A link goes to YouTube for that. Live streams have chat instead.
- **Failure looks like:** opening it hides the video, or a page with no comments doesn't say why.

## Approaches

1. **Drop down below the video (picked).** It's what he described. The video gives up some height while it's open.
2. **Slide out on the right, like Queue and Chat.** Always beside the video, but narrow for reading and not what he asked for.

## Decided

- **The video stays in view.** Open, it takes a bit over half the window. Scrolling on moves it to the corner as always. On a phone the comments scroll by themselves under the video.
- **The whole width is used** (asked for by the owner the same day: a left-hand column looked off). On a computer the comments are on the left and the description on the right, and the corner video lands in the space under the description. Up to 1,400 pixels wide, then centered. Smaller screens stack them.
- **Closed by default** each time a player opens, so the video stays as big as possible. It stays open from one video to the next.
- **Times** in a description or comment jump the video there. Links open in a new tab.
- **Cost:** one free lookup each for the description, a page of 30 comments, and a page of replies, out of 10,000 a day. Not the 100 searches. Nothing is asked until it's opened, and nothing is saved.
