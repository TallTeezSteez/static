---
name: team-review
description: Get finished app work checked by someone who didn't build it, from the other AI (Claude or Codex) when it has usage left, and list what to hide or cut. Use for a second opinion, on medium and large jobs, or when an app is getting messy.
---

# Check finished work

1. Check a whole batch at once, the way `.team/previews.md` says, not each job. Run `.team/run.cmd precheck.py`. Fix what it finds first.
2. Pick the checker: `tester` for medium jobs, then `reviewer` as well for large ones, and `security` when it touches sign-in, sharing, uploads, keys or payments. Use the other side than the builder if it has usage, otherwise a fresh thread on the same side.
3. Send a short card with `delegate_task`, the way `.team/handoff.md` says: the goal, the "Done when" checks, where the proof is, the branch and its base, the preview link, the skills the job needed, and "Follow `.team/roles/<role>.md`. Change nothing."
4. Check each must-fix against the real files. The checker can be wrong; say which ones you turned down and why.
5. Send all real fixes to the builder in one message. A fresh review task checks the fixes and what they could have broken.
6. Write the result and the CHECK line (see `.team/lead.md`) in the pull request, and tell the owner in a line or two.

If the builder and checker still disagree on something that matters, the owner picks. Give him the choice in plain words.

## What to hide or cut
Every review ends with this list, also when the owner only says "it's getting messy". Go through the screens as a new person would.
- **Cut:** nobody uses it, or something newer does it better
- **Hide:** useful sometimes, so it goes behind a menu or in settings
- **Merge:** two things that are nearly the same

At most 5, biggest win first: what it is, why, and what would be lost. Taking something out is a normal job with a brief and a go, and people's data is kept or exported first.
