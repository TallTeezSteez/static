---
name: team-scale
description: Make the server plan and cost table for the next size up. Which companies, what it costs per month, what breaks first, and how to move without losing data. Use when an app grows, or when the owner asks what it would cost.
---

# The next size up

1. **Where are we really?** People per day, database size, uploads, busiest minute, monthly bill. Measured, not guessed. No numbers yet? Say so and give the assumption.
2. **What breaks first?** Usually open database connections, one slow question to the database, uploads on one disk, or email limits. Try it with made-up load on our own test copy, never on someone else's service without checking their rules.
3. **Fix the cheap thing first.** An index or a smaller picture often buys more than a bigger server. Do we need the next stage yet?
4. **The three stages** in `.team/servers.md`: home, first customers, big. For each: the companies, what runs where, cost per month, what one person has to do each week.
5. **The cost table** at 10, 1,000 and 100,000 users, for our own servers and for cloud companies. Look up every price today on the official page, with link and date. Show the sum, not only the answer: users x use x price. Include backups, email, uploads, watching it, and time.
6. **How we move up** without losing data: back up, copy, compare the counts, switch on the owner's go, keep the old one until he says it can go. Write the way back.
7. **What it means for the price:** update the business page. Does a paying person still cover their own cost?
8. **Show the owner** one pick, the monthly cost, what triggers it ("at about 800 people a day"), and what happens if we wait.

Nothing is created or paid for without his go.
