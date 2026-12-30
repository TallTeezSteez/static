# Toolkit

What we use, why, and what we left out. Looked up on Dec 21, 2026. The tool scout checks it once a month. Prices and licences change, so check again before anyone pays or installs.

**How a skill gets into an app** (third-party skills can run code):
1. Read its files first: scripts, hooks, what it sends or downloads.
2. The owner's go, once per app, for the list in "Every app".
3. Per app, never for the whole PC, or it loads into every chat: `npx skills add <repo> --skill <name> --agent claude-code codex`, with `DISABLE_TELEMETRY=1` set.
4. Commit only `skills-lock.json`. It pins the exact version, and `npx skills install` brings the skills back on another computer. Keep the files themselves out of Git: they aren't ours to pass on.

Where a skill disagrees with the team's pages, the team's pages win. That goes first for fonts, colors and layout.

## Every app
| Tool | Good for | Licence | What we found |
|---|---|---|---|
| `frontend-design` from `anthropics/skills` | Screens that don't look like AI made them | Apache 2.0 | Text only |
| `impeccable` as a command: `npx impeccable detect <address>` | Finds tired AI design habits, without using a model | Apache 2.0 | Use the command only. The full install adds a hook that runs after every edit |
| `@accesslint/cli` | Contrast, labels, keyboard | MIT | Runs on the PC. Its MCP sends pages to their server, so skip that |
| `vercel-react-best-practices` from `vercel-labs/agent-skills` | Fast React and Next.js | MIT | Text only, 70 short rules, reads the ones it needs |
| `web-design-guidelines`, same repo | A check of the finished screen | MIT, says the repo | Text only |
| `supabase-postgres-best-practices` from `supabase/agent-skills` | Good Postgres, wherever it runs | MIT | Text only |
| `better-auth-best-practices` from `better-auth/skills` | Sign-in | None given for the skill, MIT for Better Auth | Text only. No licence, so never copy it into a repo |
| Playwright | Clicks through our screens, tests, before and after pictures | Apache 2.0 | T3 Code's own browser does the quick looks |
| shadcn/ui, Radix, Tailwind | Parts we restyle, never as they come | MIT | |

## When the job needs it
| Tool | When | Cost |
|---|---|---|
| Next.js dev loop skill (`vercel/next.js`, `next-dev-loop`) | A stubborn Next.js bug | Free, MIT |
| `vercel-composition-patterns` | Shared parts that got too many switches | Free, MIT |
| `vercel-react-native-skills`, Expo | A phone app | Free to build. The stores cost money |
| `supabase` skill and its connection | Only to move an older app off it | Free |
| Stripe skill (`stripe-best-practices`) and connection | Payments. Test mode only until the owner says go | A part of each sale |
| Taste Skill (`Leonxlnx/taste-skill`) | A logo, or a page that sells an app. Not app screens: it has its own fonts and layout rules, and a hook that runs after every answer | Free, MIT |
| Anthropic's design plugin | A second look at a screen or its words, if it's on the PC already | Free, Apache 2.0 |
| Motion | Movement plain CSS can't do | Free, MIT |
| PostHog, Sentry | A public app: what people use, what breaks. Off by default at home, and the privacy page says so | Free to start. Sentry's paid plan is from $26 a month |
| Neon connection | A test database per preview | Free plan |
| Penpot | He wants to draw himself | Free, can run at home |
| `find-skills` (`vercel-labs/skills`) | The tool scout's monthly look | Free, MIT |

## Left out
| Tool | Why |
|---|---|
| Superpowers, the whole set | Good, but it starts in every chat and brings its own planning steps next to ours. We kept three habits: find the cause first, a failing test before the fix, proof before "done" |
| Neon's skills | They steer towards parts only Neon has |
| `building-components` | For people who publish parts for others |
| Storybook | The look's own preview page does this with nothing to install |
| Figma | We design as real screens in code. It costs money per person |
| Separate logo skill | Taste Skill has one |

## Connections (MCP)
GitHub goes through `gh`, and pages through T3 Code's own browser. Add another connection only for a job that needs it, with the smallest rights, and switch it off after. Each one loads into every chat.
