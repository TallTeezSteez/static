import type { Deps, Pick } from './types';
import { kvGet, kvSet } from './db';
import { VIDEO_COLS } from './events';
import { countSearch, spendSearches, upsertVideos } from './gather';
import { rowToCandidate, toPick } from './picks';
import { scoreVideo } from './score';
import { loadSettings } from './settings';
import { isShort } from './quality';
import { QuotaError, YouTube } from './youtube';

const CACHE_MS = 12 * 3600_000; // the same search again inside half a day is answered from here, for free
const FRESH_CACHE_MS = 3600_000; // newest-first and today's videos go stale much sooner
const DAY_MS = 86400_000;
const SORTS = ['relevance', 'date', 'viewCount'] as const;
const WINDOWS = { any: 0, today: DAY_MS, week: 7 * DAY_MS, month: 30 * DAY_MS, year: 365 * DAY_MS };
export const MAX_QUERY = 200;
export const WATCHED = 'You watched this';

export type SearchSort = (typeof SORTS)[number];
export type SearchWhen = keyof typeof WINDOWS;
export type SearchFilters = { sort: SearchSort; when: SearchWhen };
export type SearchPage = { results: Pick[]; next: string | null };
type Saved = { at: string; ids: string[]; next: string | null };

/** Reads the filters off a request. Anything unknown is YouTube's own default. */
export function searchFilters(sort: string | null, when: string | null): SearchFilters {
  return { sort: SORTS.find((s) => s === sort) ?? 'relevance', when: when && Object.hasOwn(WINDOWS, when) ? (when as SearchWhen) : 'any' };
}

/**
 * Searches all of YouTube for what the owner typed. Unlike the picks nothing is judged here: seen, hidden and
 * blocked-word videos all come back, in YouTube's order. Only Shorts are left out.
 *
 * Results are saved as 'lookup' videos so Watch Later, progress and thumbs work on them, but a lookup never
 * turns up in the picks by itself: searching for something once is not asking for more of it.
 */
export async function searchYouTube(deps: Deps, key: string, query: string, filters: SearchFilters, page = ''): Promise<SearchPage> {
  const { db } = deps;
  const q = query.trim().replace(/\s+/g, ' ').slice(0, MAX_QUERY);
  const keyFor = (p: string) => `lookup:${filters.sort}:${filters.when}:${p}:${q.toLowerCase()}`;
  const cacheKey = keyFor(page);
  const maxAge = filters.sort === 'date' || filters.when === 'today' ? FRESH_CACHE_MS : CACHE_MS;
  const now = deps.now();
  const cached = await kvGet<Saved>(db, cacheKey);
  if (cached && now.getTime() - Date.parse(cached.at) < maxAge) return { results: await loadResults(deps, cached.ids), next: cached.next };

  // A later page has to ask for exactly the same stretch of time as the first, so count back from when that one ran.
  const first = page ? await kvGet<Saved>(db, keyFor('')) : null;
  const from = first ? Date.parse(first.at) : now.getTime();
  const publishedAfter = filters.when === 'any' ? undefined : new Date(from - WINDOWS[filters.when]);

  const yt = new YouTube(key, deps.fetch);
  let found: { ids: string[]; next: string | null };
  try {
    found = await yt.find(q, { pageToken: page, order: filters.sort, publishedAfter });
    await countSearch(db, now);
  } catch (e) {
    if (e instanceof QuotaError) await spendSearches(db, now); // the daily gather can stop trying too
    throw e;
  }
  const videos = (await yt.videoDetails(found.ids)).filter((v) => !isShort(v));
  await upsertVideos(db, videos, (await loadSettings(db)).topics, 'lookup');
  const keep = new Set(videos.map((v) => v.id));
  const ids = found.ids.filter((id) => keep.has(id));
  await kvSet(db, cacheKey, { at: now.toISOString(), ids, next: found.next } satisfies Saved);
  return { results: await loadResults(deps, ids), next: found.next };
}

/** Saved videos as cards, in the order asked for. Watched ones stay and say so. */
export async function loadResults(deps: Deps, ids: string[]): Promise<Pick[]> {
  if (ids.length === 0) return [];
  const r = await deps.db.query<any>(
    `select ${VIDEO_COLS}, v.live_state, exists (select 1 from seen where seen.video_id = v.id) as seen
     from videos v left join channels c on c.id = v.channel_id left join vstate s on s.video_id = v.id
     where v.id = any($1) order by array_position($1::text[], v.id)`, [ids]);
  return r.rows.map((x) => {
    const s = scoreVideo(rowToCandidate(x), deps.now());
    const reason = x.seen ? WATCHED : s.isNew && s.progressS <= 30 ? '' : s.reason;
    const pick: Pick = { ...toPick(s), isNew: false, reason };
    if (x.live_state !== 'none') pick.live = x.live_state;
    return pick;
  });
}
