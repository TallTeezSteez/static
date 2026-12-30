# Which model does what

Made by the app-team repo. Change it there, not here.

| Level | Use it for | Claude | Codex |
|---|---|---|---|
| best | Hard code, design, sign-in and data rules, judging large jobs | opus, high effort | gpt-6.3-astra, medium effort |
| standard | Most building, testing, writing and research | sonnet, medium effort | gpt-6.2-sol, medium effort |
| quick | Finding files, renaming, lists, simple repeat steps | haiku | gpt-6-luna, medium effort |
| free | First drafts, lists, names, shortening logs | local model | local model |

The Lead picks with the steps in `.team/lead.md`. This table is only the first guess, for when the
scoreboard has no winner yet and both sides have usage.

| Role | Level | First try | Why |
|---|---|---|---|
| lead | best | either | Whichever has usage; the repo holds the memory |
| product-designer | best | either | No scoreboard result yet |
| ui-designer | best | either | No scoreboard result yet |
| front-end-developer | standard | either | Either for routine screens. Use best for tricky shared state. |
| back-end-developer | standard | either | Either for routine code. Use best for sign-in, data moves and architecture. |
| writer | standard | local draft | Free first drafts; either side edits |
| security | best | the other side | The side that didn't build it |
| hosting | standard | either | Mostly scripts, settings and measuring |
| market-scout | standard | either | Whichever has more usage left |
| business-and-launch | standard | either | No scoreboard result yet |
| tester | standard | the other side | The side that didn't build it |
| reviewer | best | the other side | The side that didn't build it |
| tool-scout | standard | either | Whichever has more usage left |

- One failed try: same model with high effort. Still failing: one level up, or the other side. Say so.
- The step-by-step part of a best-level job (placing, importing, renaming) drops to standard.
- The local model never edits code, never checks work, and stays off while Unreal is open on that PC.
- If a model name stops working, change it once in `team/roster.json` in the app-team repo.
