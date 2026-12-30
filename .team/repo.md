# Every repo the same

- **Names** are lowercase with dashes, for repos, folders and files. Leave names a tool needs, like `README.md` or `Dockerfile`.
- **Place:** each repo sits in the same `Developer` folder on every computer.
- **One rule book:** rules go in `AGENTS.md`. `CLAUDE.md` holds only `@AGENTS.md`. An older app with its rules in `CLAUDE.md` keeps them until a job moves them over, whole.
- **Start** with the latest, work on a branch, push before you stop.

| Top folder | Holds |
|---|---|
| `src/` | The app |
| `public/` | Pictures and icons it shows |
| `db/` | Migrations and sample data |
| `tests/` | Tests |
| `theme/` | The family look, copied in |
| `docker/` | What runs it at home |
| `docs/` | Help for people who use or install it |
| `scripts/` | Small helpers |

At the top: `README.md`, `LICENSE`, `AGENTS.md`, `CLAUDE.md`, `DESIGN.md`, `CHANGELOG.md`, `.env.example`. A repo with several apps has `apps/` and `packages/` instead of `src/`. An older app moves to this one step at a time, not in one big change.

**The README** is for a stranger: what annoying thing it fixes, a real picture, how to try it, how to run it at home in under five minutes, how to back up and update, the licence, and credits for outside parts.

## Licence, in plain words
Without a licence, nobody may use the code, even when they can see it.
- **MIT:** anyone can do anything with it, also put it in a closed, paid product. They only keep the notice.
- **AGPL:** anyone can use, change and even sell it, but whoever runs a changed version for others has to share their changes.

The owner picked **AGPL for his apps**, so nobody turns one into a closed subscription, and MIT for this team. Ask again for each new app. Two things to know: code under some other licences can't go into an AGPL app, and Apple's store has had trouble with it when several people own the code. So an outside contributor agrees in writing that we may also release their part through the stores.

## Checks
- They run on GitHub's machines, free for public repos. **Never on the owner's PC for a public repo:** strangers could run code on it.
- `team-checks.yml` comes with the team and looks for personal info on every pull request. `checks.yml` builds and tests the app.
- `precheck.py --pr` won't pass a pull request with a check that failed, never ran or is still running.

## Personal info
None in code, sample data, pictures, commits or pull requests: no real names, emails, addresses, workplaces, home network details, PC folder names or real data. Use made-up people and `example.com`.
- `privacy.py` checks what a branch adds. It knows general patterns, and the owner's own words from a private list on his PC (`privacy.py --words`). On GitHub that list is the secret `PRIVATE_WORDS`, set per repo from the file, never pasted in chat: `gh secret set PRIVATE_WORDS < <the file>`. A stranger's pull request can't use the secret, so `precheck.py --pr` checks it again here, with the list. Never merge without it.
- Look at pictures by eye. No script reads them.

## Going public
**An old private repo is never switched to public.** Its history goes with it. Public means a new, clean repo:
1. Copy only the files the app needs into a new folder. No `.git`, notes, old plans, exports, real data or backups.
2. Made-up sample data. New keys for everything the old repo ever held.
3. `.team/run.cmd privacy.py --all`, then read the file list yourself, and look at every picture.
4. The commits use GitHub's noreply address.
5. A licence, and a check that every outside part's licence fits it.
6. The `security` role's full check: sign-in, who can see what, what the internet can reach.
7. The owner's go. The old repo stays private and gets archived later, on his word.
