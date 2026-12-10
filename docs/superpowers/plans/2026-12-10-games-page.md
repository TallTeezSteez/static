# Games Page Implementation Plan

**Goal:** A Games tab with upcoming PC, Xbox and PlayStation releases (list and calendar) and gaming news by platform; plus photos on stories that arrive without one.

**Architecture:** `lib/games.ts` owns release dates (IGDB fetch, normalize, store, page data) and reuses `lib/paper.ts` for news. Paper sections marked `page: 'games'` are skipped by the paper and printed by Games. `components/Games.tsx` is the page.

**Tech Stack:** Next.js, Postgres (`pg`), vitest, IGDB v4 on Twitch app tokens.

**Spec:** `docs/superpowers/specs/2026-12-10-games-page-design.md`

## Global Constraints

- Free tiers only; no new keys or packages.
- Schema changes are additive (`create table if not exists`).
- Theme rules: no hand-written colors; `node theme/check.mjs` passes.

## Review Focus

- IGDB sends something unexpected (error object, missing game) → nothing is saved, the old list stays. Test: `normalizeReleases` garbage cases; failed update test.
- A release date moves → the old day disappears. Test: "a date that moved replaces the old one".
- No Twitch keys → page says how to add them, no network call. Test: "does nothing without Twitch keys".
- A release "today" in Denver must not vanish or slide a day. Test: `today` is the settings time zone's day.
- Gaming articles must not also print in the paper. Test: "keeps it out of the paper".

## Tasks

- [x] **1. Paper changes** (`lib/paper.ts`, `lib/rss.ts`, `tests/paper.test.ts`): `page` on sections; `ADDED_FEEDS_V3`, `STARTER_VERSION = 3`; `pageImage(html, pageUrl): string`; `leadWithPhoto(articles): Article[]`; image fill on insert; export `toArticle`.
- [x] **2. Releases** (`lib/schema.ts`, `lib/games.ts`, `tests/games.test.ts`): table `releases`; `normalizeReleases(rows): Release[]`; `refreshReleases(deps, { force? }): ReleaseRefresh`; `buildGames(deps): GamesPage`.
- [x] **3. API** (`lib/api.ts`): `GET /api/games`, `POST /api/games/refresh`; the daily job also refreshes releases.
- [x] **4. Page** (`components/Games.tsx`, `components/App.tsx`, `components/Paper.tsx`, `app/app.css`): tab, filter, list, calendar, news.
- [x] **5. Check:** `npm test`, `npm run typecheck`, `npm run build`, `node theme/check.mjs`, and a look at desktop and phone sizes with made-up data.
