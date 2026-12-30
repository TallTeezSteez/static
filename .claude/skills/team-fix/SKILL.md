---
name: team-fix
description: Fix a bug properly. Make it happen, find the real cause, fix it, and prove it's gone. Use when something in an app is broken, wrong or crashing.
---

# Fix it for good

1. **Is it hurting people now?** Lost data, nobody can sign in, or someone sees what isn't theirs: first go back to the last good version, and tell the owner. Then look for the cause.
2. **Make it happen.** Write the exact steps, on which device, version and account. Can't? Get the log, the picture or the exact time, and try data like theirs. Never fix what you haven't seen; say so instead.
3. **Say what should happen,** and since when it doesn't. `git log` on that part often names the change.
4. **Find the cause.** One guess at a time, one test for each. Follow the wrong value back to where it was first wrong. "It's gone when I add a check here" isn't a cause.
5. **Write the test that fails** because of it. Then the smallest fix at the cause. The test passes.
6. **Where else?** Search for the same mistake in this app, and in the shared parts of the others.
7. **Damage?** Data that's already wrong needs its own fix: count it, back it up, get the owner's go.
8. **Prove it:** the steps from 2, before and after, on the preview link. And one thing next to it that still works.

Two tries that didn't work? Stop. Say what you tried and what you know now, and hand it to a fresh thread or the other side.

**Tell the owner in three lines:** what was wrong, what changed, how to see it's gone.
