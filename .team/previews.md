# Try it now, check it later

The owner keeps going while testing happens beside it. He never waits for a check to see his change or to ask for the next one. Nothing gets into the main version unchecked, or before he has tried it.

## Two lanes
| | Preview lane | Check lane |
|---|---|---|
| When | Every change he asks for | He says "check it", he stops for the day, five jobs are waiting, or before anyone else gets it |
| What | It builds, opens, and the one changed thing works | Every scripted check, the odd cases, phone and PC, home and cloud, then tester and reviewer |
| How long | Five minutes of checking at most | As long as it needs, without him waiting |
| Result | One link he opens on his phone and his PC, marked as not fully checked | Problems as jobs, then one pull request for the whole batch |

## Preview lane
1. Branch from `next`, the branch that holds everything he's trying now. No `next` yet? Make it from the main version.
2. Build it. Run `.team/run.cmd precheck.py --base origin/next` and try the one thing that changed.
3. Merge it into `next` and push. Vercel puts it on the same link every time, so he can keep it on his home screen. Put "In preview, not fully checked" and the commit on its board row with `--update`, and keep the row.
4. Tell him the link, what to try, and what hasn't been checked, in three lines. Then start his next job. Don't wait for his verdict.

**Not in this lane:** database changes, deleting data, sign-in, payments and who can see what. Each gets its own branch, its own link with its own test database, and his go before it joins anything.

**Previews use sample data,** in their own database. Never the real one.

**No web page?** A desktop or phone app gets a test version instead: a pre-release on GitHub, or a file over the home network. Same rules, same three lines.

**A link that asks him to sign in to Vercel** is normal: previews are private. He signs in once per device.

## Check lane
1. Open one pull request from `next` to the main version. Put it on the board: `--take "Batch check DATE (#12)" --branch next`. Check one fixed commit, so building can go on.
2. Scripts first, on GitHub's machines. Then one tester for the whole batch. A reviewer only if it holds a large job, and only for that job.
3. **His next request comes first.** Stop after the check that's running, write down in the pull request what passed at which commit, and go on later.
4. A problem goes to Doing now as a job for `next`. After the fix, run only what failed and what the fix could have broken.
5. All passed and he said go: one CHECK line at the size of the biggest job, merge, then `--done` for every job in it and for the batch.

A batch that has waited two days goes first. Small batches find bugs while it's still clear what caused them.

**Both ways, before an app or a big feature is called done:** on Vercel with Neon, and in Docker with plain Postgres. A PC without Docker? GitHub's machines can start it, or the home server.

**Clean up after a merge:** the job's branch and its preview database. Look inside before you remove anything you didn't make.
