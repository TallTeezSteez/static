# Pipelines

The usual steps for each kind of job. Search for the one you need. Skip a step that doesn't apply. **S** = script, no model needed.

| Kind of job | Steps | Proof that counts |
|---|---|---|
| **New app** | `team-idea-check` > `team-new-app` > he uses it for a week > cut > grow | The main thing works on his phone, at home and online |
| **New screen** | What's its one job > sketch with real words > family look > all states > taste check > preview | 360 and 1440 wide, light and dark, longest text, empty, error |
| **New feature** | `brief` with what it replaces > `team-feature` > preview > batch check | A test that clicks through it, and one that says no to the wrong person |
| **Database change** | His go > back up (S) > add the new > move the data > compare counts (S) > the app uses it > remove the old in a later release | Old and new version both work on it, the way back was tried, counts match |
| **Moving to another database or server** | Back up (S) > copy > compare counts (S) and a few rows by eye > app reads the new one > his go > switch > old one stays, read-only, until he says it can go | Counts and logins match, uploads open, the way back works |
| **Bug** | `team-fix`: make it happen > find the cause > a test that fails > fix > it passes | The steps, before and after |
| **Too slow** | Measure the built app (S) > the one biggest cost > fix > measure again (S) | Before and after table, same device and data |
| **Sign-in or sharing** | His go > who can see what, as a table > build on the shared part > `security` | Two accounts and a stranger: each sees only their own, also after being removed |
| **Payments** | His go > test mode > price decided on our server > messages checked and safe to get twice > `security` > his go > one small real payment and refund | Paid, failed, cancelled, refunded, and the free version still has everything |
| **Words** | Local draft > writer edits > in place | Fits at 360 wide, same names everywhere |
| **Phone app** | The web app works well on a phone first > Expo > test version on his phone > store steps in `team-launch` | On a real phone: no signal, back button, keyboard, big text |
| **Release** | Batch passed > changelog in plain words > version > build (S) > install and update test > his go > publish > look at errors the next day | A clean install and an update from the last version, and how to undo it |
| **Updating the look** | Change it at its home > preview page > `look.py --update` in each app (S) > look at every screen | Same version everywhere, before and after pictures |

## Cheap checks first
Cheapest first, so a model never reviews something a script would have caught. Stop at the first failure. 1 to 3 are for every job, before he tries it. 4 and 5 run once per batch (`.team/previews.md`), before it goes into the main version.
1. `.team/run.cmd precheck.py --allow <job paths>` or a verified card (S). It also runs the personal info and family look checks
2. It builds, types are right, tests pass (S)
3. The one thing that changed works. He can try it now
4. All "Done when" checks, phone and PC, home and cloud
5. Lead for small jobs, tester for medium, tester then reviewer for large

## Release rules
- An open source app has one public repo, with the code and the downloads together. A private app keeps a second public repo just for its installers.
- **An old releases repo stays** until the app's downloads are in its own repo and an installed old version has updated itself from there. Then ask the owner.
- Downloads are built on GitHub's machines from the released commit, never by hand on a PC.
