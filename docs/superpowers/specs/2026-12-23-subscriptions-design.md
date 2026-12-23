# Subscriptions page: design

Asked for by the owner, Dec 23, 2026 ("a subscriptions page to see who I'm subscribed to... videos that my subscriptions have came out with and like newest to oldest order").

- **Why:** Static already checks his channels, but their videos are mixed into the picks and there was nowhere to see the channels themselves.
- **What:** a Subscriptions page with two tabs. Videos is everything his channels put out, newest first, under Today / Yesterday / This week / Last week / Older. Channels is who he's subscribed to, whoever posted last first; each opens a page of its own.
- **Not doing:** subscribing or unsubscribing on YouTube itself, notifications, the bell.
- **Failure looks like:** a channel he's subscribed to is missing and nothing says why.

## Getting the real list

1. **His public subscriptions (picked).** YouTube gives anyone's public subscriptions to an ordinary API key. He sets them to public, types his @handle once, and Static matches the list every day. One or two free lookups a day, and it works for each person in Static.
2. **The Google Takeout file.** Already in Settings, still offered. Private, but a snapshot: a new subscription needs a new export.
3. **Sign in with Google.** Works with private subscriptions, but needs a Google app set up by hand, and an app Google hasn't reviewed in testing mode is signed out every 7 days.

## Decided

- **Subscribed means:** brought in from YouTube, or added by hand in Static. Channels Static found or suggested don't count.
- **Matching:** YouTube's list is the truth, except channels added by hand stay and channels he removed in Static stay removed. An empty, private or failed answer changes nothing.
- **What shows in Videos:** the last 60 days (as long as the catalog keeps videos). Nothing under 3 minutes, the same no-Shorts rule as the picks. Block words don't apply: he chose these channels. Watched videos stay and say Watched. Hidden channels and "Not for me" videos stay out.
- **A channel's page** asks YouTube for its newest 50, so a quiet channel isn't blank. Those are kept as lookups: they never enter the picks by themselves.
- **The nightly clean-up** keeps each subscribed channel's newest video, so the Channels tab can always say when it last posted.
- **More than 400 channels:** the top 300 are checked every time and the rest take turns.
- **No table changes.** The matched account and the channel pictures are rows in `kv`.
