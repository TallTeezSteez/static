# Save Point

From setup onward, keep these in the app's repo. Save Point reads GitHub automatically.

- **Board** — follow [board.md](board.md). Keep one issue per job, including jobs under Next. Use one line per question, for example `Keep both views (#12)? It changes the menu. Answers: Keep both / List only`. Give two to four answers. Record the decision in the issue and use `--answered`.
- **Milestones** — agree on 5 to 8 outcomes with the owner in one list. In `docs/milestones.md` use `| # | Milestone | You can | State |`. Describe a real action. Start at `Not done`. Only after it works and the issue holds proof, write the month, like `Done, December 2026`.
- **Changelog** — in the same pull request as every noticeable change, add one plain bullet per new ability to `CHANGELOG.md`. Newest version first, with Unreleased above it for work awaiting release.
- **Pictures** — from the first real screens, keep three to six JPEG screenshots in `docs/showcase/`, numbered from `1.jpg` without gaps, best first. Use 1600 × 900, under 500 KB each. Replace affected views whenever the look changes. Only made-up data. Check every pixel for private details. Keep pictures out of Git LFS.
- **README** — one sentence saying what it is, then a short list of what it does today. Set the GitHub description and the website when there is one.

Before merging, check these yourself. `precheck.py --pr` flags likely omissions. Explain false alarms in the job issue.

## Privacy

`(private)` on a line hides it on stream only. GitHub still shows it, including earlier edits. Never include real names, customers, employers, addresses, keys, server details or money.

On private repos only, `board.py` maintains a single `Chats:` line above Goal for active T3 Code jobs. Use the same safe name as the Thread column. Public or unknown visibility omits links. Before making a repo public, check issue history too.
