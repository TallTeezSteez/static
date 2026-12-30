---
name: team-cleanup
description: Find junk building up in the app's folder (old logs, built files, leftover work copies, duplicates, big files) and list it for the owner. Nothing is deleted until he says so.
---

# Clean-up

1. Run `.team/run.cmd cleanup.py`. It only looks; it changes nothing.
2. Give the owner a short list: what it is in plain words, how big, and your advice (remove, keep, or look first). Biggest first. Skip anything tiny.
3. Wait. Remove only what he names.
   - For groups marked "safe to remove": stop the running app first, then `.team/run.cmd cleanup.py --remove <name> <name>`
   - Finished work copies: `git worktree remove <path>`. Never add `--force`: a refusal means there is unsaved work in it.
   - Files in the repo: on a branch with a pull request, so they can be brought back. Check nothing uses them first, also by name in the code.
4. Run step 1 again and tell him how much space came back.

**Online leftovers** cost money or hit limits too: old preview databases, test projects, unused keys. List those with where they are. Look inside before you suggest removing one.

**Work copies piling up?** T3 Code can tidy finished ones by itself: Settings > Worktrees > Cleanup. It's off by default. Suggest it once, with "Any local files" kept safe.

Never touch: a database or its volume, backups, uploads, `.env` files, licence files, a releases repo whose downloads haven't moved yet, or another open job's files.
