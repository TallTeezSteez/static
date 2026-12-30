# Routines

Jobs that run by themselves. The Lead offers these to the owner once and sets up only the ones he says yes to, with T3 Code's `schedule_task`. Use `freshSession`, so a run never re-reads an old thread. They report; they don't build, delete or merge.

| Routine | When | Model |
|---|---|---|
| Morning summary | Workdays, before the owner is up | quick |
| Toolkit check | First Monday of the month | standard |

**Morning summary**
> Run `.team/run.cmd board.py`, then read the open pull requests. Don't open anything else. Tell the owner in at most 8 short lines: what finished since yesterday, what's waiting on him, which pull requests still have no check by someone else, any key that runs out within two weeks, the one next job, and any row on the board that looks out of date. Plain words. Change nothing.

**Toolkit check**
> Follow `.team/roles/tool-scout.md`, "Once a month". Read `.team/toolkit.md`. Look up each item we use: still free, still kept up, licence unchanged, anything clearly better? Tell the owner in at most 6 lines, with one pick at most, its cost and its licence. Change nothing.

A scheduled run needs the PC awake with T3 Code running. Missed ones run when it's back.

## Buttons
`t3.json` adds free buttons to the project in T3 Code, under its actions: show the board, directions, check my branch, usage left, keys running out, clean-up list, and team check. They run scripts, so they use no Claude or Codex usage.
