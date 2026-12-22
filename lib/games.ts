import type { Db, Deps } from './types';
import { jsonParam, kvGet, kvSet, safeText } from './db';
import { loadSecrets, loadSettings } from './settings';
import { appToken, twitchReady } from './twitch';
import { SECTIONS, dropRepeats, leadWithPhoto, spreadSources, toArticle, type Article } from './paper';

export type PlatformId = 'pc' | 'xbox' | 'ps';
export const PLATFORMS: { id: PlatformId; name: string; section: string }[] = [
  { id: 'pc', name: 'PC', section: 'pcgaming' },
  { id: 'xbox', name: 'Xbox', section: 'xbox' },
  { id: 'ps', name: 'PlayStation', section: 'playstation' },
];

/** IGDB's platform numbers: Windows, Xbox One, Xbox Series, PS4, PS5. */
const IGDB_PLATFORM: Record<number, PlatformId> = { 6: 'pc', 49: 'xbox', 169: 'xbox', 48: 'ps', 167: 'ps' };
const IGDB = 'https://api.igdb.com/v4/release_dates';
const PAGE = 500;
const MAX_PAGES = 8;
const AHEAD_DAYS = 400;
const STALE_MS = 12 * 3600_000;
/** A game this many people on IGDB are waiting for counts as a big one. */
export const BIG_HYPES = 10;

export type Release = {
  gameId: number;
  day: string; // YYYY-MM-DD; for a loose date ("Q1 2027") this is the last day it could be
  name: string;
  url: string;
  cover: string;
  hypes: number;
  platforms: PlatformId[];
  label: string; // the date as IGDB words it: "Dec 12, 2026", "Q1 2027", "2027"
  exact: boolean; // false when only a month, quarter or year is known
};

const EXACT_DAY = /^[A-Z][a-z]{2} \d{1,2}, \d{4}$/;
const ORDER: PlatformId[] = ['pc', 'xbox', 'ps'];

/**
 * IGDB lists one row per game, platform and region. This folds them into one row per game and day,
 * with the platforms it lands on that day. Rows without a game name, a date or one of his platforms are dropped.
 */
export function normalizeReleases(rows: unknown): Release[] {
  const byKey = new Map<string, Release>();
  for (const r of Array.isArray(rows) ? rows : []) {
    const platform = IGDB_PLATFORM[Number(r?.platform?.id ?? r?.platform)];
    const game = r?.game;
    const seconds = Number(r?.date);
    const name = typeof game?.name === 'string' ? game.name.trim() : '';
    if (!platform || !name || !Number.isInteger(Number(game?.id)) || !Number.isFinite(seconds) || seconds <= 0) continue;
    const day = new Date(seconds * 1000).toISOString().slice(0, 10);
    const key = `${game.id}:${day}`;
    const label = typeof r.human === 'string' ? r.human.trim().slice(0, 40) : '';
    let rel = byKey.get(key);
    if (!rel) {
      const imageId = typeof game.cover?.image_id === 'string' && /^[a-z0-9_]+$/i.test(game.cover.image_id) ? game.cover.image_id : '';
      rel = {
        gameId: Number(game.id), day, name: name.slice(0, 200),
        url: typeof game.url === 'string' && game.url.startsWith('https://') ? game.url.slice(0, 500) : '',
        cover: imageId ? `https://images.igdb.com/igdb/image/upload/t_cover_big/${imageId}.jpg` : '',
        hypes: Math.max(0, Math.round(Number(game.hypes) || 0)), platforms: [], label, exact: EXACT_DAY.test(label),
      };
      byKey.set(key, rel);
    }
    if (!rel.platforms.includes(platform)) rel.platforms.push(platform);
  }
  const out = [...byKey.values()];
  for (const r of out) r.platforms.sort((a, b) => ORDER.indexOf(a) - ORDER.indexOf(b));
  return out.sort((a, b) => a.day.localeCompare(b.day) || b.hypes - a.hypes || a.name.localeCompare(b.name));
}

export type ReleaseRefresh = { ok: boolean; count: number; skipped?: 'fresh' | 'no-keys'; error?: string };

/**
 * Pulls the next 13 months of releases for his platforms from IGDB (free, on the same Twitch keys as the Live tab).
 * Runs at most every 12 hours unless forced. If IGDB is down or says no, the list already saved stays as it is.
 */
export async function refreshReleases(deps: Deps, opts: { force?: boolean } = {}): Promise<ReleaseRefresh> {
  const { db } = deps;
  const now = deps.now();
  const secrets = await loadSecrets(db);
  if (!twitchReady(secrets)) return { ok: false, count: 0, skipped: 'no-keys' };
  const last = await kvGet<{ at: string }>(db, 'games:releases');
  if (!opts.force && last && now.getTime() - Date.parse(last.at) < STALE_MS) return { ok: true, count: 0, skipped: 'fresh' };
  try {
    const token = await appToken(deps);
    const from = Math.floor(now.getTime() / 1000) - 86400;
    const to = from + AHEAD_DAYS * 86400;
    const raw: unknown[] = [];
    for (let page = 0; page < MAX_PAGES; page++) {
      const res = await deps.fetch(IGDB, {
        method: 'POST',
        signal: AbortSignal.timeout(15_000),
        headers: { 'client-id': secrets.twitchId!, authorization: `Bearer ${token}`, accept: 'application/json', 'content-type': 'text/plain' },
        body: `fields date,human,platform,game.name,game.url,game.hypes,game.cover.image_id; where date >= ${from} & date < ${to} & platform = (${Object.keys(IGDB_PLATFORM).join(',')}) & game.hypes > 0; sort date asc; limit ${PAGE}; offset ${page * PAGE};`,
      });
      if (!res.ok) throw new Error(`the game database answered ${res.status}`);
      const rows = await res.json();
      if (!Array.isArray(rows)) throw new Error('the game database sent something unexpected');
      raw.push(...rows);
      if (rows.length < PAGE) break;
    }
    const releases = normalizeReleases(raw);
    if (releases.length) {
      await db.query(
        `insert into releases (game_id, day, name, url, cover, hypes, platforms, label, exact, fetched_at)
         select x."gameId", x.day, x.name, x.url, x.cover, x.hypes, array(select jsonb_array_elements_text(x.platforms)), x.label, x.exact, $2
         from jsonb_to_recordset($1::jsonb) as x("gameId" int, day text, name text, url text, cover text, hypes int, platforms jsonb, label text, exact boolean)
         on conflict (game_id, day) do update set name = excluded.name, url = excluded.url, cover = excluded.cover, hypes = excluded.hypes,
           platforms = excluded.platforms, label = excluded.label, exact = excluded.exact, fetched_at = excluded.fetched_at`,
        [jsonParam(releases.map((r) => ({ ...r, name: safeText(r.name) }))), now]);
      // a date that moved or was pulled is no longer in the fresh list, so its old row goes
      await db.query('delete from releases where fetched_at < $1', [now]);
    }
    await kvSet(db, 'games:releases', { at: now.toISOString(), error: null });
    return { ok: true, count: releases.length };
  } catch (e) {
    const error = e instanceof Error ? (e.name === 'TimeoutError' ? 'the game database took too long' : e.message) : String(e);
    await kvSet(db, 'games:releases', { at: last?.at || new Date(0).toISOString(), error: error.slice(0, 200) });
    return { ok: false, count: 0, error };
  }
}

export type GamesPage = {
  date: string;
  today: string; // YYYY-MM-DD in his time zone
  keys: boolean; // Twitch keys are saved, so release dates can load
  releases: Release[];
  releasesAt: string | null;
  releasesError: string | null;
  bigHypes: number;
  news: { id: string; name: string; platform: PlatformId | null; articles: Article[] }[];
  feedProblems: number;
};

function localDay(now: Date, tz: string): string {
  try { return new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' }).format(now); }
  catch { return now.toISOString().slice(0, 10); }
}

async function loadReleases(db: Db, from: string): Promise<Release[]> {
  const r = await db.query<any>('select * from releases where day >= $1 order by day, hypes desc, name limit 4000', [from]);
  return r.rows.map((x) => ({ gameId: x.game_id, day: x.day, name: x.name, url: x.url, cover: x.cover, hypes: x.hypes, platforms: x.platforms, label: x.label, exact: x.exact }));
}

/** Everything the Games page shows: what's coming out from today on, and the last week of gaming news by platform. */
export async function buildGames(deps: Deps): Promise<GamesPage> {
  const { db } = deps;
  const now = deps.now();
  const settings = await loadSettings(db);
  const today = localDay(now, settings.tz);
  const state = await kvGet<{ at: string; error: string | null }>(db, 'games:releases');
  const sections = SECTIONS.filter((s) => s.page === 'games' && !settings.hiddenSections.includes(s.id));
  const recent = await db.query<any>(
    `select * from articles where section = any($2::text[]) and coalesce(published_at, fetched_at) > $1
     order by coalesce(published_at, fetched_at) desc limit 600`,
    [new Date(now.getTime() - 7 * 86400_000), sections.map((s) => s.id)]);
  const all = dropRepeats(recent.rows.map((r) => toArticle(r)));
  const problems = await db.query<any>('select count(*) as n from feeds where enabled and last_error is not null and section = any($1::text[])', [sections.map((s) => s.id)]);
  return {
    date: now.toISOString(),
    today,
    keys: twitchReady(await loadSecrets(db)),
    releases: await loadReleases(db, today),
    releasesAt: state && Date.parse(state.at) > 0 ? state.at : null,
    releasesError: state?.error || null,
    bigHypes: BIG_HYPES,
    news: sections.map((s) => ({
      id: s.id, name: s.name, platform: PLATFORMS.find((p) => p.section === s.id)?.id ?? null,
      articles: leadWithPhoto(spreadSources(all.filter((a) => a.section === s.id), s.size ?? 12)),
    })).filter((s) => s.articles.length > 0),
    feedProblems: Number(problems.rows[0].n),
  };
}
