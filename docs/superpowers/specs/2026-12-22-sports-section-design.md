# Sports section: design

Asked for by the owner, Dec 22, 2026. Built from the request; the choices marked "builder's call" are open to change.

- **Why:** football is not the only sport, and he wants one place to keep up with his team.
- **What:** the Football tab becomes Sports. A tab each for football, baseball, NHL, soccer and basketball, switched on or off in Settings > Sports. Each favorite team gets a page with its record, games, news and videos. The Eagles are the starting team.
- **Not doing:** standings tables, player stats, alerts, college sports.
- **Constraints:** free sources, no new keys, no table changes.

## Approaches

1. **ESPN's free feed for scores, news searches read when the page opens (picked).** The football board already used ESPN, and the other sports have the same shape. Nothing is added to the Paper or the Reader.
2. Add each team as feeds in the Reader. Saving stories would work, but every team would also fill the Reader and leave feeds behind when it is removed.
3. A paid sports data service. Steadier, but not free.

## Builder's calls

- Soccer is MLS, the Premier League and the Champions League on one board.
- Up to six favorite teams, from the NFL, MLB, NHL, NBA, MLS and Premier League.
- News is the last week from ESPN, Bing News and Google News, each story once, checked every 15 minutes.
- Videos come from one YouTube search per team every 12 hours, out of the shared daily 100. They stay out of Tonight's picks.
- The Paper's Football section and the Watch tab's Football shelf are unchanged.
- The old `#football` link opens Sports.
