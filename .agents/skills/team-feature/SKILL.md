---
name: team-feature
description: Plan and build one feature all the way through, from the screen to the data to the test. Use after "go" on a feature that touches more than one role.
---

# One feature, all the way through

1. **Look first.** Does the app, or a shared part (`.team/stack.md`), already do most of this? Extend that. Check directions.
2. **Draw the thin line:** one screen, one action, one table, one test. It works end to end before anything gets wider.
3. **Agree the middle** before two roles start: what the screen sends, what comes back, who may see it, what each error says. Put it in the job's issue. One owner per decision.
4. **The screen:** `product-designer` for a new flow, `ui-designer` for the look. Show the owner a real screen early, with all states: loading, empty, error, full.
5. **The data:** `back-end-developer`. A database change, deleting data, sign-in, payments or who can see what waits for the owner's go, with a way back that was tried.
6. **Sharing:** what do the partner, the guest and the stranger see? Test it with three accounts.
7. **Same at home and online.** Does it need a key, a timed job or a service? It still has to work in Docker without a cloud account, or be clearly optional.
8. **Preview link,** then his next job (`.team/previews.md`).
9. **Proof:** one test that clicks through it like a person, one that says no to the wrong person, pictures on phone and PC.
10. **What went away?** Name what this replaced, and take it out in the same job.
