# How our apps are built

The defaults, so nobody decides them again. Another choice needs a reason and the owner's yes.

| Part | Default | At home |
|---|---|---|
| App | Next.js and TypeScript, on Vercel | The same app in Docker |
| Database | Plain Postgres, on Neon | Postgres in Docker |
| Sign-in | Built into the app with Better Auth, users in our own database | The same |
| Look | The family look, with shadcn/ui and Radix parts restyled, never as they come | The same |
| Photos and files | Anything that speaks S3 | A folder on the server, or S3 at home |
| Live updates | From our own server: Postgres listen/notify and server-sent events, or a check every few seconds | The same |
| Timed jobs | A job table in Postgres that's safe to run twice. In the cloud a timer calls it | A small worker beside the app |
| Email | Any SMTP service, set by a key | Optional. Everything works without it, also a new password (an admin can make a link) |
| Phone app | Expo, once the web app works well on a phone | Asks for the server's address |

## The rule: runs both ways
**Nothing only Vercel, Neon or Supabase has.** Look in the code for `@vercel/`, `@neondatabase/` and `@supabase/` before calling an app done. Each one needs a plain way beside it, picked by a setting.
- Settings come from `.env`, and `.env.example` lists every one with what it's for. A missing optional key turns that part off politely.
- One Docker file and one command: `docker compose up -d`. The app sets up its database by itself, the first visitor makes the first account with a code from the log, and updating is pulling the new version.
- Test both before "done": the cloud version, and a clean Docker start plus an update from the last version with data in it.

## Shared parts: once for all apps
Sign-in, settings, the account menu, backups, sharing and the look are made once and reused.
- Two apps need the same thing? Move it to the shared part in the same job.
- Apps in one repo share a folder (`packages/`). Apps in different repos get a copy by script with a version, like the look.
- **One family, one account:** the owner's family apps share one login and one profile picture. Each app also has to work alone, for someone who only wants that one. So an app may use the shared account, but never needs another app to be there.

## Sharing from day one
Every row belongs to a person or a household, and says who may see and change it. Even when the first version has only one user. Adding this later means touching everything.

## Moving an app's data
Back up first. Copy, never move. Compare the counts of every table, open some rows and files, and sign in with a test account. The old one keeps running, read-only, until the owner says go, and stays for as long as he wants after that.

## Leaving Supabase
Its free plan has two projects and running it at home takes many pieces. What an older app uses it for has to land somewhere: tables to Postgres, its access rules to checks on our server **and tests that prove them**, sign-in to Better Auth (people keep their password if it can be moved, otherwise they get a reset link), files to S3, live updates and timed jobs as above.
