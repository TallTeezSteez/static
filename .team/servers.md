# The server plan

One per app. The `hosting` role fills it in with the `team-scale` skill. Give it to the owner to keep in his own notes. It never goes on GitHub. Three stages. For each: the companies, the cost per month, what breaks first, and how we move up without losing data.

| Stage | For whom | Usually |
|---|---|---|
| **1. Home** | The owner and his family | Docker on his home server: the app, Postgres, a folder for files. Backups go somewhere else too |
| **2. First customers** | Up to a few hundred | Vercel's paid plan, a small Neon database, file storage, email. Or one rented server with the same Docker setup, cheaper and more work |
| **3. Big** | Thousands and up | Several copies of the app behind one address, a bigger Postgres with a second copy, files on their own service, someone who gets woken up |

```markdown
# <App>: the server plan

**Now:** stage __, __ people a day, database __ GB, files __ GB, $__ a month. Looked up on: ____

| | 1. Home | 2. First customers | 3. Big |
|---|---|---|---|
| App runs on | | | |
| Database | | | |
| Files | | | |
| Email | | | |
| Backups, and the last time one was restored | | | |
| Who gets told when it's down | | | |
| **Cost per month** | | | |
| Work per week | | | |
| Breaks first | | | |
| Move up when | | | |

| Cost per month | 10 users | 1,000 users | 100,000 users |
|---|---|---|---|
| Our own servers | | | |
| Cloud companies | | | |
| The sums, with links and dates | | | |

## Moving from 1 to 2, and from 2 to 3
Back up > copy > compare counts > the owner's go > switch > old one stays, read-only. The way back:
```

## Always
- The same Docker setup runs in every stage, so no company can hold us.
- A backup counts only after it was restored. Try it every three months.
- A spending limit wherever there is one, and a warning at half of it.
- Only the app's own door is open to the internet, over https. Never the database.
- Home is fine for family, not for customers: one power cut or one bad disk, and there's no one at the desk.

Today's prices to start from are in `.team/playbook.md`. Look them up again.
