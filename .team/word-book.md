# Word book: plain words to app words

Agents: search this file for the words you need. Don't read it all into the thread.
The owner's own shortcuts are in `.team/my-words.md`, and they win over this file.

Each row: what the owner might say | the app word | what it means.

## Screens and look

| You might say | App word | What it means |
|---|---|---|
| the look of all my apps | design system | The shared font, sizes, colors and parts every app uses |
| a named color or size | token, variable | One name used everywhere, so changing it once changes all |
| the building blocks | components | Buttons, menus and boxes that get reused |
| what's biggest gets seen first | hierarchy | Size, weight and space that show what matters |
| it feels crowded | spacing, white space | The empty room around things |
| it changes to fit my phone | responsive | The layout moves around for each screen size |
| the menu with three lines | navigation menu | How you get to the other pages |
| the box that pops up over the page | dialog, modal | A small window you have to answer |
| the little message that comes and goes | toast | Says something worked, then leaves |
| the gray shapes while it loads | skeleton | Shows where things will be |
| the screen when there's nothing yet | empty state | Says what goes here and how to start |
| when my mouse is on it | hover | The look of something you point at |
| the outline when I press Tab | focus ring | Shows where the keyboard is |
| can't read the gray text | contrast | How much the text stands out from what's behind it |
| works for people who can't see well | accessibility (a11y) | Usable with a screen reader, keyboard or big text |
| dark mode | theme | A full set of colors to switch to |
| the picture in the browser tab | favicon | The tiny logo |
| the thing people remember | signature idea | The one part that's only ours |
| rough sketch of a screen | wireframe | Boxes and words, no colors yet |
| fake version I can click | prototype | Looks real, nothing behind it |

## How an app works

| You might say | App word | What it means |
|---|---|---|
| the part I see | front end | What runs in your browser or phone |
| the part behind it | back end, server | Does the work and guards the data |
| where everything is saved | database (Postgres) | Tables with all the data |
| one sheet in the database | table | Rows of one kind of thing |
| changing how data is stored | migration | A numbered step that changes the tables |
| how two programs talk | API | The questions one can ask the other |
| it shows up on the other phone right away | live updates, realtime | Changes are sent without reloading |
| it does something every night | timed job, cron | Work that starts by itself |
| pictures people add | uploads, file storage (S3) | Files kept outside the database |
| works without internet | offline, sync | Keeps going, and catches up later |
| put it on my home screen like an app | installable web app (PWA) | A website with an icon and its own window |
| a real app from the store | native app | Built for the phone, comes from Apple or Google |
| code other people made | package, dependency | Parts we use, each with a licence |
| settings for each place it runs | environment variables, .env | Addresses and keys kept outside the code |

## Sign-in and safety

| You might say | App word | What it means |
|---|---|---|
| proving it's you | authentication | Password, passkey or link |
| what you're allowed to do | authorization, permissions | Who can see or change what |
| sign in with my face or fingerprint | passkey | No password to remember or steal |
| code from my phone | two-step sign-in (2FA) | A second proof |
| it remembers me | session | How long you stay signed in |
| sign in with Google | single sign-on (OAuth) | Another company says it's you |
| one login for all my apps | shared account | Same account and picture in each app |
| password for a program | API key, secret | Lets one program use another. Never in the code |
| scrambled so nobody can read it | encryption | Only the key opens it |
| can someone get in? | security review | Trying the ways in before someone else does |

## Getting it online

| You might say | App word | What it means |
|---|---|---|
| a link to try it | preview | This change, online, only for us |
| the real one | production | What people use |
| putting it online | deploy | Sending a version to the server |
| go back to yesterday's | roll back | The last good version again |
| the folder on GitHub | repo | The code with its whole history |
| my own copy to work on | branch | Changes that don't touch the main version yet |
| asking to put it in | pull request | Shows what changes, and runs the checks |
| putting it in | merge | The change becomes part of the main version |
| robots that check it | CI, checks | Tests that run by themselves |
| the box it runs in at home | Docker container | The app with everything it needs |
| running it myself | self-hosting | On your own server, not a company's |
| my web address | domain | Like example.com, paid per year |
| computer I rent | VPS, server | Runs all day in a data center |
| they run the computers for me | cloud, managed hosting | You pay by use, they do the upkeep |
| copies close to people | CDN | Pictures and pages load faster everywhere |
| is it up? | uptime | How much of the time it works |
| it can't keep up | load, scaling | More people than it can handle |

## Money and launch

| You might say | App word | What it means |
|---|---|---|
| free, and anyone can see the code | open source | With a licence that says what's allowed |
| we run it, they pay | hosted plan, SaaS | Paying for the running, not the features |
| paying every month | subscription, recurring revenue | Money that comes back until they stop |
| when it pays for itself | break-even | Income covers cost |
| what one person costs us | cost per user | All bills, divided by people |
| people leaving | churn | How many stop each month |
| they came back | retention | Still using it after a week or a month |
| page that explains it | landing page | One page: what it fixes, and a button |
| what makes us different | positioning | Why this one, for these people |
| smallest thing worth using | MVP | Small, but truly useful |
| the rules people agree to | terms of service | What both sides may expect |
| what we do with their data | privacy policy | What we keep, why, and how to delete it |
| pretend payments | test mode | Everything works, no real money |

## When something's wrong

| You might say | App word | What it means |
|---|---|---|
| it crashed | error, exception | The program hit something it couldn't handle |
| it used to work | regression | A change broke something old |
| do it again to see it | reproduce | Exact steps that make it happen |
| the diary of what it did | log | Lines with times, to find what went wrong |
| slow the first time | cold start | The server was asleep |
| slow to answer | latency | Time between asking and getting |
| it asks the database too much | slow query, missing index | One question that takes too long |
| old version keeps showing | cache | A saved copy that wasn't refreshed |
