# How real companies do it

What we learned from open-source apps that sell hosting next to a free version you run yourself. The `business-and-launch` and `hosting` roles add to it. Each fact has a link and a date. **Prices: look them up again before you use one.**

## The pattern
The app is free and open. Money comes from running it for people who don't want to. Four that do it, looked up on Dec 21, 2026:

| | [AFFiNE](https://affine.pro/pricing), notes and whiteboard | [Plausible](https://plausible.io), website numbers | [Ghost](https://ghost.org/about/), publishing | [Bitwarden](https://bitwarden.com/pricing/), passwords |
|---|---|---|---|---|
| Free at home | Up to [10 people per workspace](https://affine.pro/self-host) | Yes, with a few cloud-only parts | Yes, everything | Not looked up yet |
| Licence | Most is MIT. The [server's licence](https://github.com/toeverything/AFFiNE/blob/canary/packages/backend/server/LICENSE) needs a paid plan for production | [AGPL](https://plausible.io/blog/open-source-licenses), so nobody can sell it closed | MIT | Not looked up yet |
| They charge for | Cloud space, more people, AI | Hosting, by visits, from $9 a month | Hosting, from $18 a month billed yearly | $19.80 a year, a family of 6 for $47.88 a year |
| How it runs | At home: the app, Postgres and Redis in [one Docker file](https://github.com/toeverything/AFFiNE/tree/canary/.docker/selfhost) | [Rented servers at Hetzner, database at UpCloud, Bunny in front](https://plausible.io/privacy) | At home: [from about $10 a month](https://docs.ghost.org/hosting/) for a small server | Not looked up yet |
| Size | Not public | Not looked up yet | About $11 million a year, 30,000 customers, a non-profit | Not looked up yet |

## What we take from it
1. **The hosted and the home version are the same app.** One Docker image. That keeps the home version good, because we use it too.
2. **AFFiNE's limit isn't for us.** It stops free at 10 people and closes part of its server. Our promise is every feature, for everyone. We learn how it's set up, and never use its server code.
3. **AGPL protects the promise.** Plausible moved to it because big companies could sell their work without giving back.
4. **Rented servers are enough for a long time.** Plausible runs on ordinary servers from two companies, not on a pile of cloud services. Cloud plans cost more per user and save time. Time is worth it at the start, money later.
5. **A family price sells.** Bitwarden's six-person plan costs less than three single ones, paid once a year, so card fees stay small.
6. **What people pay for:** no setup, backups, updates and someone who answers. Say it in those words.

Not found: what AFFiNE pays for servers or who hosts its cloud. Don't guess it.

## Prices to start from
Looked up on Dec 21, 2026.

| What | Free | After that |
|---|---|---|
| [Vercel](https://vercel.com/pricing), runs the app | Yes, [personal or non-commercial use only](https://vercel.com/legal/terms) | $20 a month, with $20 of use in it |
| [Neon](https://neon.com/pricing), Postgres | 1 GB per project, 100 hours of a full-size computer a month | $0.106 per hour of that, $0.35 per GB a month |
| [Cloudflare R2](https://developers.cloudflare.com/r2/pricing/), files | 10 GB | $0.015 per GB a month, $0.0185 for new accounts from Jan 1, 2027 |
| [Resend](https://resend.com/pricing), email | 3,000 a month, 100 a day | $20 a month for 50,000 |
| [Stripe](https://stripe.com/pricing), cards | No monthly fee | 2.9% + $0.30 per sale in the US, and [0.7%](https://stripe.com/billing/pricing) for subscriptions |
| Small rented server in the US | No | About $20 a month at Hetzner, [second-hand source](https://bestusavps.com/reviews/hetzner/). Check their own page |
| [Apple](https://developer.apple.com/programs/) / [Google](https://support.google.com/googleplay/android-developer/answer/6112435) stores | No | $99 a year / $25 once |

## Learn next
Add to this page when a job needs it: what a restore looks like at a real company, who gets woken up, how refunds and sales tax work, terms and privacy pages explained.
