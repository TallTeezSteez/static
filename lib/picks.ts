import type { Db, Deps, Pick, Settings, TimeBucket } from './types';
import { loadSettings } from './settings';
import { pickSet, scoreVideo, type Candidate, type Scored } from './score';
import { loadTuning, type Tuning } from './taste';
import { MAX_SECONDS, MIN_SECONDS, isJunk } from './quality';

export { MIN_SECONDS };
const SHOWN_LIMIT = 5; // shown this many times without a click: stop offering it (unless the pool runs dry)

const TIME_RANGES: Record<TimeBucket, [number, number]> = {
  short: [10 * 60, 30 * 60],
  hour: [30 * 60, 80 * 60],
  long: [80 * 60, Infinity],
};

export type PickQuery = { shelf?: string; time?: TimeBucket; n?: number; exclude?: string[]; count?: boolean; sort?: 'new' };

const CANDIDATE_COLS = `v.id, v.title, v.channel_id, v.channel_title, v.duration_s, v.published_at, v.views, v.thumb, v.embeddable, v.topics,
            v.made_for_kids, v.lang,
            coalesce(c.subscribed, false) as subscribed, coalesce(c.watch_count, 0) as watch_count,
            coalesce(c.recent_count, 0) as recent_count, coalesce(c.rating, 0) as rating,
            coalesce(s.shown, 0) as shown, coalesce(s.vote, 0) as vote, coalesce(s.progress_s, 0) as progress_s,
            coalesce(s.later, false) as later`;

/** Every video that may be offered at all: long enough, not seen, not turned down, channel not hidden, not junk, and not only on shelves that are switched off. */
export async function loadCandidates(db: Db, blockWords: string[], hiddenTopics: string[] = []): Promise<Candidate[]> {
  const off = new Set(hiddenTopics);
  const r = await db.query<any>(
    `select ${CANDIDATE_COLS}
     from videos v
     left join channels c on c.id = v.channel_id
     left join vstate s on s.video_id = v.id
     where v.duration_s >= ${MIN_SECONDS} and v.duration_s <= ${MAX_SECONDS} and v.live_state = 'none'
       and v.source <> 'lookup'
       and not exists (select 1 from seen where seen.video_id = v.id)
       and coalesce(s.skipped, false) = false and coalesce(s.vote, 0) >= 0
       and coalesce(c.hidden, false) = false
     order by v.published_at desc nulls last
     limit 6000`,
  );
  return r.rows
    .filter((x) => !isJunk({ title: x.title, channelTitle: x.channel_title, madeForKids: x.made_for_kids, lang: x.lang }, blockWords))
    .map(rowToCandidate)
    .filter((c) => c.topics.length === 0 || c.topics.some((t) => !off.has(t)));
}

export function rowToCandidate(x: any): Candidate {
  return {
    id: x.id, title: x.title, channelId: x.channel_id, channelTitle: x.channel_title, durationS: Number(x.duration_s),
    publishedAt: x.published_at ? new Date(x.published_at).toISOString() : null, views: Number(x.views), thumb: x.thumb,
    embeddable: x.embeddable, topics: x.topics || [], subscribed: x.subscribed, watchCount: Number(x.watch_count),
    recentCount: Number(x.recent_count), rating: Number(x.rating), shown: Number(x.shown), vote: Number(x.vote),
    progressS: Number(x.progress_s), later: x.later,
  };
}

export function toPick(s: Scored): Pick {
  return {
    id: s.id, title: s.title, channelId: s.channelId, channelTitle: s.channelTitle, durationS: s.durationS,
    publishedAt: s.publishedAt, views: s.views, thumb: s.thumb, embeddable: s.embeddable, topics: s.topics,
    isNew: s.isNew, reason: s.reason, progressS: s.progressS, later: s.later,
  };
}

function fitsShelf(c: Candidate, shelf: string | undefined, settings: Settings): boolean {
  if (!shelf) return true;
  if (shelf === 'regulars') return c.subscribed || c.watchCount > 0 || c.rating > 0;
  const topic = settings.topics.find((t) => t.id === shelf);
  if (!topic) return false;
  return c.topics.includes(shelf) && c.durationS >= topic.minMinutes * 60;
}

/** Chooses from candidates already in memory. Returns fewer than asked, with exhausted=true, when the pool runs dry. */
export function selectPicks(all: Candidate[], q: PickQuery, settings: Settings, now: Date, rng: () => number, tuning?: Tuning): { picks: Pick[]; exhausted: boolean } {
  const n = Math.min(60, Math.max(1, q.n ?? 6));
  const exclude = new Set(q.exclude || []);
  const range = q.time ? TIME_RANGES[q.time] : null;
  const pool = all.filter((c) =>
    !exclude.has(c.id) && fitsShelf(c, q.shelf, settings) && (!range || (c.durationS >= range[0] && c.durationS < range[1])));
  if (q.sort === 'new') { // plain newest first: no scoring, no limits per channel
    const newest = pool.sort((a, b) => (b.publishedAt || '').localeCompare(a.publishedAt || '') || (a.id < b.id ? -1 : 1)).slice(0, n);
    return { picks: newest.map((c) => toPick(scoreVideo(c, now))), exhausted: newest.length < n };
  }
  // A dozen or fewer: one per channel and a spread of topics. A long list: let good channels show up two or three times.
  const big = n > 12;
  const opts = {
    n, mixNew: q.shelf === 'regulars' ? 0 : settings.mixNew, rng,
    maxPerTopic: q.shelf ? undefined : big ? Math.ceil(n / 3) : 3,
    maxPerChannel: big ? (q.shelf ? 2 : 3) : 1,
  };

  let chosen = pickSet(pool.filter((c) => c.shown < SHOWN_LIMIT).map((c) => scoreVideo(c, now, tuning)), opts);
  if (chosen.length < n) chosen = pickSet(pool.map((c) => scoreVideo(c, now, tuning)), opts); // dry: bring back the passed-over ones
  return { picks: chosen.map(toPick), exhausted: chosen.length === pool.length }; // short of n only because of the per-channel limit: there is still more to scroll to
}

async function markShown(db: Db, ids: string[], now: Date): Promise<void> {
  if (ids.length === 0) return;
  await db.query(
    `insert into vstate (video_id, shown, last_shown, updated_at) select unnest($1::text[]), 1, $2, $2
     on conflict (video_id) do update set shown = vstate.shown + 1, last_shown = $2`,
    [ids, now],
  );
}

export async function getPicks(deps: Deps, q: PickQuery): Promise<{ picks: Pick[]; exhausted: boolean }> {
  const settings = await loadSettings(deps.db);
  const result = selectPicks(await loadCandidates(deps.db, settings.blockWords, settings.hiddenTopics), q, settings, deps.now(), deps.rng, await loadTuning(deps.db, settings));
  if (q.count !== false) await markShown(deps.db, result.picks.map((p) => p.id), deps.now());
  return result;
}

export const QUIZ_VIDEOS = 12;

/** A mixed handful for the taste quiz to ask about: mostly channels he hasn't met, nothing he already gave a thumb. Doesn't count as showing them. */
export async function getQuizVideos(deps: Deps): Promise<Pick[]> {
  const settings = await loadSettings(deps.db);
  const all = (await loadCandidates(deps.db, settings.blockWords, settings.hiddenTopics)).filter((c) => c.vote === 0 && c.progressS === 0);
  return selectPicks(all, { n: QUIZ_VIDEOS }, { ...settings, mixNew: 0.8 }, deps.now(), deps.rng, await loadTuning(deps.db, settings)).picks;
}

/** Videos he started and didn't finish, latest first. Includes ones he found by searching. */
async function loadResume(db: Db, now: Date): Promise<Pick[]> {
  const r = await db.query<any>(
    `select ${CANDIDATE_COLS}
     from vstate s join videos v on v.id = s.video_id left join channels c on c.id = v.channel_id
     where s.progress_s > 30 and s.skipped = false and s.vote >= 0 and coalesce(c.hidden, false) = false
       and not exists (select 1 from seen where seen.video_id = v.id)
     order by s.updated_at desc limit ${RESUME_COUNT}`);
  return r.rows.map((x) => toPick(scoreVideo(rowToCandidate(x), now))).map((p) => ({ ...p, reason: '' })); // the row's own heading says why
}

export type Home = {
  resume: Pick[];
  tonight: Pick[];
  shelves: { id: string; name: string }[]; // each opens as its own page
  counts: { catalog: number; channels: number; seen: number };
  lastGather: string | null;
  hasKey: boolean;
};

export const TONIGHT_COUNT = 40; // the first screens of the wall; the rest loads as he scrolls
const RESUME_COUNT = 12;

/** What the Watch screen opens with: the start of the wall of recommendations, and the shelves that have anything in them. */
export async function getHome(deps: Deps, hasKey: boolean): Promise<Home> {
  const { db } = deps;
  const settings = await loadSettings(db);
  const all = await loadCandidates(db, settings.blockWords, settings.hiddenTopics);
  const now = deps.now();
  const resume = await loadResume(db, now);
  const tonight = selectPicks(all, { n: TONIGHT_COUNT, exclude: resume.map((p) => p.id) }, settings, now, deps.rng, await loadTuning(db, settings)).picks;
  await markShown(db, tonight.map((p) => p.id), now);
  const shelves = [...settings.topics.filter((t) => !settings.hiddenTopics.includes(t.id)).map((t) => ({ id: t.id, name: t.name })), { id: 'regulars', name: 'Your regulars' }]
    .filter((s) => all.some((c) => fitsShelf(c, s.id, settings)));
  const counts = await db.query<any>(
    `select (select count(*) from videos where source <> 'lookup') as catalog, (select count(*) from channels where not hidden) as channels,
            (select count(*) from seen) as seen`);
  const last = await db.query<any>(`select max(finished_at) as at from gather_log where ok`);
  return {
    resume, tonight, shelves,
    counts: { catalog: Number(counts.rows[0].catalog), channels: Number(counts.rows[0].channels), seen: Number(counts.rows[0].seen) },
    lastGather: last.rows[0]?.at ? new Date(last.rows[0].at).toISOString() : null,
    hasKey,
  };
}
