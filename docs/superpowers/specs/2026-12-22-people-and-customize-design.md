# People and Customize: design

Approved by the owner, Dec 22, 2026 (picked "his own login, by invite link" over a separate copy of the site).

- **Why:** the owner wants to send someone a link, have them open it, and let them tweak the videos and pages they see. Static had one password and one set of choices, so their changes would have changed the owner's.
- **What:** Settings > People (owner only) makes a one-time invite link. Whoever opens it picks a name and password and gets their own Static, opening on Settings > Customize. The owner has the same Customize section: video shelves, pages, paper sections and games news on or off, plus add a shelf or a channel.
- **Not doing:** open sign-up, sharing picks between people, per-person API keys.
- **Approaches:** (1) one site, each person gets a copy of the tables in a Postgres schema of their own (picked: the owner's rows are never touched, existing SQL works as it is, nothing can leak through a forgotten `where`); (2) a person column on every table (every query has to remember it); (3) a second deployment (its own database, keys and updates to look after).
- **How it works:** `handle()` in `lib/api.ts` looks up who is signed in and swaps `db` for `personDb(...)`, which sets `search_path` inside each transaction (safe on Neon's pooled connection). `Db.owner` points back at the owner's tables for the two shared things: the keys, and the count of YouTube searches used today.
- **Rules:** links work once and for 7 days, and only a hash is stored. Wrong passwords are counted per person. Automatic searches for invited people stop at 48 a day, so the owner's morning run of 24 always fits. A new person is given the starter channels' and searches' videos and the starter feeds' articles, never anything that shows what the owner watches. Ten people at most.
- **Off means off, not deleted:** `hiddenTabs`, `hiddenTopics` and `hiddenSections` list what is switched off, so anything new shows up by default.
- **Database:** adds `people`, `invites` and a `person` column on `sessions`. Everything in `TABLES` is also created once per person. Adding a table or column to `SCHEMA` reaches everyone by itself.
