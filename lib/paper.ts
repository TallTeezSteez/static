import type { Db, Deps, Pick } from './types';
import { jsonParam, kvGet, kvSet, safeText } from './db';
import { loadSettings } from './settings';
import { loadCandidates, selectPicks } from './picks';
import { feedTitle, isFeed, pageImage, parseFeed } from './rss';
import { getWeather, type Weather } from './weather';

/** Sections with a `page` stay out of the paper: 'games' ones print on the Games page, 'reader' ones only show in the Reader. */
export const SECTIONS: { id: string; name: string; topic?: string; size?: number; page?: 'games' | 'reader' }[] = [
  { id: 'portwatch', name: 'GTA 6 port watch', size: 10 },
  { id: 'scene', name: 'Leaks, jailbreaks & hacks', size: 10 },
  { id: 'ai', name: 'AI', topic: 'ai' },
  { id: 'local', name: 'Local models' },
  { id: 'server', name: 'Home server' },
  { id: 'builds', name: 'GitHub & cool projects' },
  { id: 'hvac', name: 'HVAC trade', topic: 'shoptalk' },
  { id: 'hunting', name: 'Hunting', topic: 'outdoors' },
  { id: 'tech', name: 'Tech', topic: 'tech' },
  { id: 'football', name: 'Football', topic: 'football' },
  { id: 'truecrime', name: 'True crime', topic: 'truecrime' },
  { id: 'gaming', name: 'Gaming', page: 'games', size: 12 },
  { id: 'pcgaming', name: 'PC', page: 'games', size: 12 },
  { id: 'xbox', name: 'Xbox', page: 'games', size: 12 },
  { id: 'playstation', name: 'PlayStation', page: 'games', size: 12 },
  { id: 'reader', name: 'Reader only', page: 'reader' },
];

/** Added in starter version 3: Xbox, PlayStation and all-platform gaming news for the Games page. */
export const ADDED_FEEDS_V3: { url: string; title: string; section: string }[] = [
  { url: 'https://news.xbox.com/en-us/feed/', title: 'Xbox Wire', section: 'xbox' },
  { url: 'https://www.purexbox.com/feeds/latest', title: 'Pure Xbox', section: 'xbox' },
  { url: 'https://blog.playstation.com/feed/', title: 'PlayStation Blog', section: 'playstation' },
  { url: 'https://www.pushsquare.com/feeds/latest', title: 'Push Square', section: 'playstation' },
  { url: 'https://www.eurogamer.net/feed', title: 'Eurogamer', section: 'gaming' },
  { url: 'https://www.gematsu.com/feed', title: 'Gematsu', section: 'gaming' },
  { url: 'https://www.gamespot.com/feeds/game-news/', title: 'GameSpot', section: 'gaming' },
  { url: 'https://feeds.feedburner.com/ign/games-all', title: 'IGN', section: 'gaming' },
];

/** Added in starter version 2: the port watch and scene sections, and replacements for feeds that stopped answering. */
export const ADDED_FEEDS_V2: { url: string; title: string; section: string }[] = [
  { url: 'https://viportlive.com/feed.xml', title: 'VIPortLive', section: 'portwatch' },
  { url: 'https://gta6pcport.blog/rss.xml', title: 'GTA 6 PC Port Blog', section: 'portwatch' },
  { url: 'https://news.google.com/rss/search?q=Whiplash+GTA+6+when:7d&hl=en-US&gl=US&ceid=US:en', title: 'News: Whiplash', section: 'portwatch' },
  { url: 'https://news.google.com/rss/search?q=%22GTA+6%22+PC+port+when:2d&hl=en-US&gl=US&ceid=US:en', title: 'News: GTA 6 PC port', section: 'portwatch' },
  { url: 'https://github.com/DexNom.atom', title: 'DexNom (Whiplash lead) on GitHub', section: 'portwatch' },
  { url: 'https://github.com/Marvisak.atom', title: 'Marvisak (VIctory) on GitHub', section: 'portwatch' },
  { url: 'https://github.com/codec-d.atom', title: 'codec-d (CGBJ) on GitHub', section: 'portwatch' },
  { url: 'https://wololo.net/feed/', title: 'Wololo', section: 'scene' },
  { url: 'https://news.google.com/rss/search?q=PS5+jailbreak+OR+Xbox+jailbreak+OR+console+homebrew+when:3d&hl=en-US&gl=US&ceid=US:en', title: 'News: console jailbreaks', section: 'scene' },
  { url: 'https://news.google.com/rss/search?q=leak+source+code+OR+SDK+OR+GDK+when:3d&hl=en-US&gl=US&ceid=US:en', title: 'News: code & SDK leaks', section: 'scene' },
  { url: 'https://www.bleepingcomputer.com/feed/', title: 'BleepingComputer', section: 'scene' },
  { url: 'https://www.404media.co/rss/', title: '404 Media', section: 'scene' },
  { url: 'https://hackaday.com/blog/feed/', title: 'Hackaday', section: 'scene' },
  { url: 'https://insider-gaming.com/feed/', title: 'Insider Gaming', section: 'scene' },
  { url: 'https://www.videogameschronicle.com/feed/', title: 'VGC', section: 'scene' },
  { url: 'https://news.google.com/rss/search?q=%22local+LLM%22+OR+llama.cpp+OR+Ollama+when:3d&hl=en-US&gl=US&ceid=US:en', title: 'News: local models', section: 'local' },
  { url: 'https://noted.lol/rss/', title: 'Noted', section: 'server' },
  { url: 'https://news.google.com/rss/search?q=HVAC+industry+when:3d&hl=en-US&gl=US&ceid=US:en', title: 'News: HVAC industry', section: 'hvac' },
];

/** Starter feeds that stopped answering (Reddit blocks servers; the other two sites moved). Switched off once, not deleted. */
export const RETIRED_FEEDS = [
  'https://www.reddit.com/r/LocalLLaMA/top/.rss?t=day',
  'https://www.reddit.com/r/selfhosted/top/.rss?t=day',
  'https://hvacrschool.com/feed/',
  'https://www.contractingbusiness.com/rss.xml',
];

/**
 * Added in starter version 5: the same news searches through Bing. Unlike Google's, they come with a picture and the
 * article's real address. Google's stay on; a story found by both is printed once, with the picture.
 */
export const bing = (q: string) => `https://www.bing.com/news/search?q=${encodeURIComponent(q).replace(/%20/g, '+')}&format=rss`;
export const ADDED_FEEDS_V5: { url: string; title: string; section: string }[] = [
  { url: bing('GTA 6 PC port'), title: 'News with photos: GTA 6 PC port', section: 'portwatch' },
  { url: bing('Whiplash GTA 6'), title: 'News with photos: Whiplash', section: 'portwatch' },
  { url: bing('PS5 jailbreak OR Xbox jailbreak OR console homebrew'), title: 'News with photos: console jailbreaks', section: 'scene' },
  { url: bing('source code leak OR SDK leak'), title: 'News with photos: code & SDK leaks', section: 'scene' },
  { url: bing('local LLM OR llama.cpp OR Ollama'), title: 'News with photos: local models', section: 'local' },
  { url: bing('HVAC industry'), title: 'News with photos: HVAC industry', section: 'hvac' },
];

/** Switched off in starter version 4: GitHub took the VIctory-NVIDIA repo down (it answers 451, "unavailable for legal reasons"). */
export const RETIRED_FEEDS_V4 = ['https://github.com/trustno1-coder/VIctory-NVIDIA/commits.atom'];

/** Starter feeds. They show their health in Settings > Paper, where any of them can be swapped. */
export const DEFAULT_FEEDS: { url: string; title: string; section: string }[] = [
  { url: 'https://simonwillison.net/atom/everything/', title: 'Simon Willison', section: 'ai' },
  { url: 'https://www.theverge.com/rss/ai-artificial-intelligence/index.xml', title: 'The Verge AI', section: 'ai' },
  { url: 'https://arstechnica.com/ai/feed/', title: 'Ars Technica AI', section: 'ai' },
  { url: 'https://huggingface.co/blog/feed.xml', title: 'Hugging Face', section: 'local' },
  { url: 'https://ollama.com/blog/rss.xml', title: 'Ollama', section: 'local' },
  { url: 'https://selfh.st/rss/', title: 'selfh.st', section: 'server' },
  { url: 'https://www.servethehome.com/feed/', title: 'ServeTheHome', section: 'server' },
  { url: 'https://hnrss.org/show?points=100', title: 'Show HN', section: 'builds' },
  { url: 'https://mshibanami.github.io/GitHubTrendingRSS/daily/all.xml', title: 'GitHub Trending', section: 'builds' },
  { url: 'https://github.blog/feed/', title: 'GitHub Blog', section: 'builds' },
  { url: 'https://www.achrnews.com/rss/articles', title: 'ACHR News', section: 'hvac' },
  { url: 'https://www.outdoorlife.com/feed/', title: 'Outdoor Life', section: 'hunting' },
  { url: 'https://www.rokslide.com/feed/', title: 'Rokslide', section: 'hunting' },
  { url: 'https://www.fieldandstream.com/feed/', title: 'Field & Stream', section: 'hunting' },
  { url: 'https://arstechnica.com/feed/', title: 'Ars Technica', section: 'tech' },
  { url: 'https://www.theverge.com/rss/index.xml', title: 'The Verge', section: 'tech' },
  { url: 'https://www.pcgamer.com/rss/', title: 'PC Gamer', section: 'pcgaming' },
  { url: 'https://www.rockpapershotgun.com/feed', title: 'Rock Paper Shotgun', section: 'pcgaming' },
  { url: 'https://www.espn.com/espn/rss/nfl/news', title: 'ESPN NFL', section: 'football' },
  { url: 'https://profootballtalk.nbcsports.com/feed/', title: 'ProFootballTalk', section: 'football' },
  { url: 'https://lawandcrime.com/feed/', title: 'Law & Crime', section: 'truecrime' },
  { url: 'https://www.crimeonline.com/feed/', title: 'Crime Online', section: 'truecrime' },
  ...ADDED_FEEDS_V2,
  ...ADDED_FEEDS_V3,
  ...ADDED_FEEDS_V5,
];

const FEED_STALE_MS = 3 * 3600_000;
const FEED_BATCH = 8;
const KEEP_DAYS = 14;

const STARTER_VERSION = 5;

async function insertFeeds(db: Db, feeds: { url: string; title: string; section: string }[]): Promise<void> {
  await db.query(
    `insert into feeds (url, title, section) select x.url, x.title, x.section
     from jsonb_to_recordset($1::jsonb) as x(url text, title text, section text) on conflict (url) do nothing`,
    [jsonParam(feeds)]);
}

/**
 * A new paper gets every starter feed. A paper seeded before version 2 (stored as `true`) gets only what version 2 added,
 * and the dead starter feeds switched off, so feeds he removed himself stay removed. Version 3 added the Games page feeds.
 */
export async function seedFeeds(db: Db): Promise<void> {
  const seeded = await kvGet<boolean | number>(db, 'feeds:seeded');
  const version = seeded === true ? 1 : typeof seeded === 'number' ? seeded : 0;
  if (version >= STARTER_VERSION) return;
  if (version === 0) {
    await insertFeeds(db, DEFAULT_FEEDS);
  } else {
    if (version < 2) {
      await insertFeeds(db, ADDED_FEEDS_V2);
      await db.query('update feeds set enabled = false where url = any($1::text[])', [RETIRED_FEEDS]);
    }
    if (version < 3) await insertFeeds(db, ADDED_FEEDS_V3);
    if (version < 4) await db.query('update feeds set enabled = false where url = any($1::text[])', [RETIRED_FEEDS_V4]);
    await insertFeeds(db, ADDED_FEEDS_V5);
  }
  await kvSet(db, 'feeds:seeded', STARTER_VERSION);
}

export type FeedRow = { id: number; url: string; title: string; section: string; enabled: boolean; lastOk: string | null; lastError: string | null };

export async function listFeeds(db: Db): Promise<FeedRow[]> {
  await seedFeeds(db);
  const r = await db.query<any>('select * from feeds order by section, title');
  return r.rows.map((f) => ({
    id: f.id, url: f.url, title: f.title, section: f.section, enabled: f.enabled,
    lastOk: f.last_ok ? new Date(f.last_ok).toISOString() : null, lastError: f.last_error,
  }));
}

export async function addFeed(db: Db, url: string, section: string): Promise<boolean> {
  if (!/^https?:\/\/\S+$/.test(url) || !SECTIONS.some((s) => s.id === section)) return false;
  await db.query(`insert into feeds (url, section) values ($1, $2) on conflict (url) do update set section = $2, enabled = true`, [url.slice(0, 500), section]);
  return true;
}

/** GitHub activity feeds also list stars, follows and forks; only the actual work goes in the paper. */
const GITHUB_NOISE = /\b(starred|started following|forked|made .* public)\b/i;
const SAME_HOST_GAP_MS = 1500;

class TryLater extends Error {}

/** Google News titles end with " - Outlet"; the outlet makes a better byline than the search's name. */
export function splitOutlet(title: string): { title: string; outlet: string } | null {
  const i = title.lastIndexOf(' - ');
  if (i < 10 || title.length - i > 63) return null;
  return { title: title.slice(0, i).trim(), outlet: title.slice(i + 3).trim() };
}

const IMAGE_LOOKUPS = 4;
const IMAGE_CATCHUP = 12;
const NO_PAGE_PICTURE = ['https://news.google.com/%', 'https://github.com/%'];

async function lookUpImages(deps: Deps, articles: { id: number; url: string }[]): Promise<void> {
  await Promise.all(articles.map(async (a) => {
    try {
      const res = await deps.fetch(a.url, { signal: AbortSignal.timeout(5_000), headers: { 'user-agent': 'Static/1.0 (personal feed reader)', accept: 'text/html' } });
      if (!res.ok) return;
      const image = pageImage((await res.text()).slice(0, 300_000), a.url);
      if (image) await deps.db.query('update articles set image = $2 where id = $1', [a.id, image.slice(0, 1000)]);
    } catch { /* no picture is fine */ }
  }));
}

/**
 * New articles that came without a picture get the one their own page names for link previews.
 * Only the newest few per feed, and a page that is slow or says no is simply skipped.
 */
async function fillImages(deps: Deps, added: { id: number; url: string; image: string }[]): Promise<void> {
  await lookUpImages(deps, added.filter((a) => !a.image).slice(0, IMAGE_LOOKUPS));
}

/**
 * Catches up recent articles that still have no picture (ones from before pictures were looked up, or past a feed's
 * first few). A dozen per update, newest first, and each article is only ever tried once.
 */
export async function catchUpImages(deps: Deps): Promise<number> {
  const { db } = deps;
  const tried = (await kvGet<number[]>(db, 'images:tried')) || [];
  const r = await db.query<any>(
    `select id, url from articles where image = '' and url not like all($1::text[]) and not (id = any($2::int[]))
       and coalesce(published_at, fetched_at) > $3 order by coalesce(published_at, fetched_at) desc limit $4`,
    [NO_PAGE_PICTURE, tried, new Date(deps.now().getTime() - 3 * 86400_000), IMAGE_CATCHUP]);
  if (r.rows.length === 0) return 0;
  await lookUpImages(deps, r.rows);
  await kvSet(db, 'images:tried', [...tried, ...r.rows.map((x) => x.id)].slice(-600));
  return r.rows.length;
}

export type RefreshResult = { checked: number; ok: number; failed: number; added: number };

async function readOneFeed(deps: Deps, feed: any, now: Date, result: RefreshResult): Promise<void> {
  const { db } = deps;
  result.checked += 1;
  try {
    const res = await deps.fetch(feed.url, {
      signal: AbortSignal.timeout(10_000),
      headers: { 'user-agent': 'Static/1.0 (personal feed reader)', accept: 'application/rss+xml, application/atom+xml, application/xml, text/xml, */*' },
    });
    if (res.status === 429) throw new TryLater();
    if (!res.ok) throw new Error(`answered ${res.status}`);
    const xml = await res.text();
    let items = parseFeed(xml, feed.url).slice(0, 30);
    // A real feed with nothing in it (a GitHub account that has been quiet) is fine. A page that isn't a feed is not.
    if (items.length === 0 && !isFeed(xml)) throw new Error(xml.trim() ? `not a feed (it starts: ${xml.trim().slice(0, 60).replace(/\s+/g, ' ')})` : 'answered with an empty page');
    if (feed.url.startsWith('https://github.com/')) items = items.filter((it) => !GITHUB_NOISE.test(it.title));
    // News searches hand back old stories too; anything past the clean-up age would only be deleted again.
    const oldest = now.getTime() - KEEP_DAYS * 86400_000;
    items = items.filter((it) => !it.publishedAt || Date.parse(it.publishedAt) > oldest);
    const source = safeText(feed.title || feedTitle(xml) || new URL(feed.url).hostname);
    const fromNewsSearch = feed.url.startsWith('https://news.google.com/');
    const rows = items.map((it) => {
      const split = fromNewsSearch ? splitOutlet(it.title) : null;
      // A news search's "summary" is only the headline and outlet again, so it is left out.
      return { ...it, summary: fromNewsSearch ? '' : it.summary, url: it.url.slice(0, 1000), title: (split ? split.title : it.title).slice(0, 300), source: safeText(it.source || (split ? split.outlet : '')).slice(0, 80) };
    });
    const ins = await db.query(
      `insert into articles (feed_id, url, title, summary, image, published_at, section, source, fetched_at)
       select $2, x.url, x.title, x.summary, x.image, coalesce(x."publishedAt", $5), $3, coalesce(nullif(x.source, ''), $4), $5
       from jsonb_to_recordset($1::jsonb) as x(url text, title text, summary text, image text, "publishedAt" timestamptz, source text)
       on conflict (url) do nothing returning id, url, image`,
      [jsonParam(rows), feed.id, feed.section, source, now]);
    result.added += ins.rows.length;
    if (!fromNewsSearch && !feed.url.startsWith('https://github.com/')) await fillImages(deps, ins.rows);
    result.ok += 1;
    await db.query(`update feeds set checked_at = $2, last_ok = $2, last_error = null, title = case when title = '' then $3 else title end where id = $1`, [feed.id, now, source]);
  } catch (e) {
    result.failed += 1;
    // "Slow down" is not broken: leave the feed due so the next update tries it again, and don't flag it in Settings.
    if (e instanceof TryLater) return;
    const msg = e instanceof Error ? (e.name === 'TimeoutError' ? 'took too long' : e.message) : String(e);
    await db.query(`update feeds set checked_at = $2, last_error = $3 where id = $1`, [feed.id, now, msg.slice(0, 200)]);
  }
}

/** Reads one saved feed right now (used when he has just subscribed to it). Returns how many articles came in. */
export async function readFeedNow(deps: Deps, url: string): Promise<number> {
  const r = await deps.db.query<any>('select id, url, title, section from feeds where url = $1', [url.slice(0, 500)]);
  if (!r.rows[0]) return 0;
  const result: RefreshResult = { checked: 0, ok: 0, failed: 0, added: 0 };
  await readOneFeed(deps, r.rows[0], deps.now(), result);
  return result.added;
}

/** Reads the feeds that are due. One feed failing is written on that feed and the rest carry on. */
export async function refreshFeeds(deps: Deps, opts: { force?: boolean } = {}): Promise<RefreshResult> {
  const { db } = deps;
  await seedFeeds(db);
  const now = deps.now();
  const due = await db.query<any>(
    `select id, url, title, section from feeds where enabled and ($1 or checked_at is null or checked_at < $2 or (last_error is not null and checked_at < $3)) order by id`,
    // a feed that failed is tried again after ten minutes, not three hours, so a fixed feed clears quickly
    [!!opts.force, new Date(now.getTime() - FEED_STALE_MS), new Date(now.getTime() - 10 * 60_000)]);
  const result: RefreshResult = { checked: 0, ok: 0, failed: 0, added: 0 };
  // Feeds on the same site go one at a time with a short pause (Google News refuses a burst); different sites go side by side.
  const byHost = new Map<string, any[]>();
  for (const feed of due.rows) {
    let host = feed.url;
    try { host = new URL(feed.url).hostname; } catch { /* a bad link still gets its own turn and fails on its own */ }
    if (!byHost.has(host)) byHost.set(host, []);
    byHost.get(host)!.push(feed);
  }
  const hosts = [...byHost.values()];
  for (let i = 0; i < hosts.length; i += FEED_BATCH) {
    await Promise.all(hosts.slice(i, i + FEED_BATCH).map(async (feeds) => {
      for (let n = 0; n < feeds.length; n++) {
        if (n > 0) await new Promise((r) => setTimeout(r, SAME_HOST_GAP_MS));
        await readOneFeed(deps, feeds[n], now, result);
      }
    }));
  }
  if (due.rows.length > 0) await catchUpImages(deps);
  await db.query(`delete from articles where not saved and coalesce(published_at, fetched_at) < $1`, [new Date(now.getTime() - KEEP_DAYS * 86400_000)]);
  return result;
}

export type Article = { id: number; feedId: number; url: string; title: string; summary: string; image: string; publishedAt: string | null; section: string; source: string; saved: boolean; read: boolean; isNew: boolean };
export type Edition = {
  date: string;
  weather: Weather | null;
  following: Article[];
  sections: { id: string; name: string; articles: Article[]; videos: Pick[] }[];
  saved: Article[];
  feedProblems: number;
};

export function toArticle(a: any, since: Date | null = null): Article {
  return {
    // older news-search stories were saved with a "summary" that is just the headline again
    id: a.id, feedId: a.feed_id, url: a.url, title: a.title, summary: a.summary.startsWith(a.title.slice(0, 40)) ? '' : a.summary, image: a.image,
    publishedAt: a.published_at ? new Date(a.published_at).toISOString() : null,
    section: a.section, source: a.source, saved: a.saved, read: a.read,
    isNew: !!since && !a.read && new Date(a.fetched_at) > since,
  };
}

/** The same story from two places (a site's own feed and a news search) is kept once, and keeps a picture if either copy had one. */
export function headlineKey(title: string): string {
  return title.toLowerCase().replace(/&[a-z]+;/g, ' ').replace(/[^a-z0-9]+/g, ' ').trim().slice(0, 70);
}

export function dropRepeats<T extends { title: string; url: string; image: string }>(articles: T[]): T[] {
  const kept = new Map<string, T>();
  return articles.filter((a) => {
    const key = headlineKey(a.title);
    const first = (key && kept.get(key)) || kept.get(a.url);
    if (!key || first) {
      // the copy that is dropped may be the one that came with a picture
      if (first && !first.image && a.image) first.image = a.image;
      return false;
    }
    kept.set(key, a); kept.set(a.url, a);
    return true;
  });
}

/** Whole-word, any case: "GDK" matches "Xbox GDK leak" but not "GDKX"; "GTA 6 PC" matches "GTA 6 PC port". */
export function matchesWatch(title: string, words: string[]): boolean {
  return words.some((w) => {
    const esc = w.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/g, '\\s+');
    return esc !== '' && new RegExp(`(^|[^a-z0-9])${esc}([^a-z0-9]|$)`, 'i').test(title);
  });
}

const VISIT_GAP_MS = 30 * 60_000;

/**
 * "New" means it came in since his last visit. Opening the paper again within half an hour counts as the same visit,
 * so the tags don't vanish when the page reloads itself after a refresh.
 */
async function lastVisitBaseline(db: Db, now: Date): Promise<Date | null> {
  const v = await kvGet<{ at: string; baseline: string | null }>(db, 'paper:visit');
  const at = v ? new Date(v.at) : null;
  const baseline = at && now.getTime() - at.getTime() < VISIT_GAP_MS ? (v!.baseline ? new Date(v!.baseline) : null) : at;
  await kvSet(db, 'paper:visit', { at: now.toISOString(), baseline: baseline ? baseline.toISOString() : null });
  return baseline;
}

/** Newest first, but one article per source before any source gets a second, so one busy site can't fill a section. */
export function spreadSources<T extends { source: string; publishedAt: string | null }>(articles: T[], max: number): T[] {
  const bySource = new Map<string, T[]>();
  for (const a of articles) { if (!bySource.has(a.source)) bySource.set(a.source, []); bySource.get(a.source)!.push(a); }
  const out: T[] = [];
  for (let round = 0; out.length < max; round++) {
    const row = [...bySource.values()].map((list) => list[round]).filter(Boolean);
    if (row.length === 0) break;
    row.sort((a, b) => String(b.publishedAt).localeCompare(String(a.publishedAt)));
    out.push(...row.slice(0, max - out.length));
  }
  return out;
}

/** The big story at the top of a section should have a picture: the newest one that does moves to the front. */
export function leadWithPhoto<T extends { image: string }>(articles: T[]): T[] {
  const i = articles.findIndex((a) => a.image);
  return i <= 0 ? articles : [articles[i], ...articles.slice(0, i), ...articles.slice(i + 1)];
}

/** Today's paper: stories matching his watch words up top, then each section's newest articles (last 36 hours, or the last week when it's been quiet) plus two videos. */
export async function buildEdition(deps: Deps, opts: { visit?: boolean } = {}): Promise<Edition> {
  const { db } = deps;
  const now = deps.now();
  const settings = await loadSettings(db);
  const since = opts.visit ? await lastVisitBaseline(db, now) : null;
  const recent = await db.query<any>(
    `select * from articles where coalesce(published_at, fetched_at) > $1 order by coalesce(published_at, fetched_at) desc limit 1500`,
    [new Date(now.getTime() - 7 * 86400_000)]);
  const off = new Set(settings.hiddenSections);
  const everything = dropRepeats(recent.rows.filter((r) => !off.has(r.section)).map((r) => toArticle(r, since)));
  // Following leads with the newest watched story that has a picture, even when the eight newest have none.
  const watched = leadWithPhoto(settings.watchWords.length ? everything.filter((a) => matchesWatch(a.title, settings.watchWords)) : []);
  const following = watched.slice(0, 8);
  const inFollowing = new Set(following.map((a) => a.id));
  const all = everything.filter((a) => !inFollowing.has(a.id));
  const dayAndHalf = now.getTime() - 36 * 3600_000;
  const candidates = await loadCandidates(db, settings.blockWords, settings.hiddenTopics);
  const used = new Set<string>();
  const sections: Edition['sections'] = [];
  for (const sec of SECTIONS) {
    if (sec.page || off.has(sec.id)) continue;
    const mine = all.filter((a) => a.section === sec.id);
    const fresh = mine.filter((a) => a.publishedAt && Date.parse(a.publishedAt) > dayAndHalf);
    const articles = leadWithPhoto(spreadSources(fresh.length >= 3 ? fresh : mine, sec.size ?? 6));
    let videos: Pick[] = [];
    if (sec.topic) {
      videos = selectPicks(candidates, { shelf: sec.topic, n: 2, exclude: [...used] }, settings, now, deps.rng).picks;
      videos.forEach((v) => used.add(v.id));
    }
    if (articles.length || videos.length) sections.push({ id: sec.id, name: sec.name, articles, videos });
  }
  const saved = await db.query<any>('select * from articles where saved order by fetched_at desc limit 100');
  const problems = await db.query<any>('select count(*) as n from feeds where enabled and last_error is not null');
  return {
    date: now.toISOString(),
    weather: await getWeather(deps, settings.location),
    following,
    sections,
    saved: saved.rows.map((r) => toArticle(r)),
    feedProblems: Number(problems.rows[0].n),
  };
}
