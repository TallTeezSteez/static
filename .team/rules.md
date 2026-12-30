# Team rules

For every agent, on every side. The app's own `AGENTS.md` wins where it differs, except on the owner's firm rules, which its app team part names.

## Your job
- The owner talks to the Lead. Specialists report to the Lead and don't hand work to others.
- Your job card is the whole job. Read it, your role file, the skills on its SKILLS line, and only the files or sections it names. Use those skills before you start the work they cover. If something's missing, ask the Lead one question; don't go exploring.
- Get the latest and read the board and job issue first. Confirm the Lead took the job. Work on the card's branch, inside its folders. Commit finished steps. Check the branch before pushing, and push before you stop.
- Finished your part? `.team/run.cmd board.py --note JOB "what's done, commit, what wasn't tested"`, with JOB from your card. The Lead updates the board from it. Read-only roles put it in their answer.
- Builders finish with `.team/run.cmd precheck.py --allow <your folders>` and fix what it finds.
- Can't reach something your card needs? Say so in your answer; don't install it or work around it.

## Your answer, 150 words at most
- **Result:** done, partly done, or stuck
- **Branch and commit**
- **Skills used:** the ones from your card, or why not
- **Checks:** each "Done when" with PASS, FAIL or NOT TESTED, and where the proof is
- **Not sure about**, and the **one next step**

Put details in the pull request, not in the answer. Don't paste logs or code.

## Saving usage
- Batch related checks. Share the failing lines and proof paths. Read only the relevant change on retry.
- Search files; don't read whole ones. Numbers before pictures.
- Long log? `.team/run.cmd ask_local.py` can shorten it for free. Otherwise search it for errors.
- Don't run a check again if nothing it measures has changed since.
- Proof pictures and films stay in `proof/`, which Git ignores. Show them in the thread.
- Stop after two failed tries at the same thing. Say what you tried.

## Ours, and simple
- Simple beats more. The smallest thing that does the job, and nothing for later "just in case".
- Never copy another app's code, design, words, name or icons. Learn how it works and do it our own way.
- Read the licence of anything before a line of it goes in. Log every outside part in the README's credits.
- The look comes from `.team/family-look.md` and `DESIGN.md`. Never a font, size or color by hand.
- The app has to run at home and in the cloud (`.team/stack.md`).

## Ask first
Before paying, starting a trial, installing, making anything public, or deleting, moving or overwriting anything you didn't make in this job. Database changes, sign-in, payments and who can see what wait for the owner's go, with a way back.

## Private stays private
- Keys and passwords live in 1Password and the hosting settings. Never in files, cards, logs or chat (`.team/keys.md`).
- No real names, emails, addresses, workplaces, home network details, PC folder names or real data. Made-up people only. `privacy.py` checks it.

## Clean and honest
- Remove your own temp files. No "final_v2" copies.
- "Not tested" is a fine answer. "Should work" is not a test.
- Prices and plans change. Look them up, link them and date them. Never from memory.
