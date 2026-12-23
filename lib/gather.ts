import type { Db, Deps, Topic, Video } from './types';
import { jsonParam, kvGet, kvSet } from './db';
import { pooled } from './pooled';
import { loadSecrets, loadSettings } from './settings';
import { worthKeepingFromSearch } from './quality';
import { STARTER_CHANNELS } from './starter';
import { syncSubscriptions } from './subs';
import { CLASSIFY_VERSION, classify } from './topics';
import { QuotaError, YouTube, YouTubeError } from './youtube';

export const UPLOADS_STALE_MS = 3 * 3600_000;
export const SEARCH_STALE_MS = 20 * 3600_000;
export const MAX_SEARCHES_PER_DAY = 24; // per run (the name is from when a day had one run)
export const SEARCH_DAILY_CAP = 72; // across every run in one day; YouTube's own limit is about 100
const MAX_CHANNELS = 400;
const ALWAYS_CHECKED = 300; // with more than MAX_CHANNELS, the ones past this take turns
const CHANNEL_BATCH = 20;
// how many questions YouTube gets at once
const CHANNELS_AT_ONCE = 40;
const DETAILS_AT_ONCE = 6;
const SEARCHES_AT_ONCE = 8;
const SEARCH_WINDOW_DAYS = 21;

export type GatherResult = {
  uploads?: { channels: number; videos: number };
  search?: { queries: number; videos: number };
  skipped: string[];
  error?: string;
};

type Stamp = { at: string };

/**
 * Saves videos into the catalog. Topics are added to, never taken away, so a search topic sticks.
 * A video also gets its channel's shelf (starter channels have one), so it shows there even when
 * its title has none of the shelf's words.
 * A 'lookup' is something the owner searched for: kept out of the picks until a gather finds it as well.
 */
export async function upsertVideos(db: Db, videos: Video[], topics: Topic[], source: 'uploads' | 'search' | 'lookup', extraTopic?: Map<string, string>): Promise<void> {
  const channelIds = [...new Set(videos.map((v) => v.channelId).filter(Boolean))];
  const channelTopic = new Map<string, string>();
  if (channelIds.length) {
    const r = await db.query<{ id: string; topic: string }>('select id, topic from channels where topic is not null and id = any($1)', [channelIds]);
    for (const row of r.rows) channelTopic.set(row.id, row.topic);
  }
  for (let i = 0; i < videos.length; i += 300) {
    const rows = videos.slice(i, i + 300).map((v) => {
      const t = new Set(classify(v, topics));
      for (const extra of [extraTopic?.get(v.id), channelTopic.get(v.channelId)]) if (extra) t.add(extra);
      return {
        id: v.id, channel_id: v.channelId, channel_title: v.channelTitle, title: v.title, description: v.description,
        published_at: v.publishedAt, duration_s: v.durationS, views: v.views, category_id: v.categoryId, tags: v.tags,
        embeddable: v.embeddable, live_state: v.liveState, scheduled_start: v.scheduledStart, topics: [...t], source, thumb: v.thumb,
        made_for_kids: v.madeForKids, lang: v.lang,
      };
    });
    await db.query(
      `insert into videos (id, channel_id, channel_title, title, description, published_at, duration_s, views, category_id, tags,
                           embeddable, live_state, scheduled_start, topics, source, thumb, made_for_kids, lang, fetched_at)
       select x.id, x.channel_id, x.channel_title, x.title, x.description, x.published_at, x.duration_s, x.views, x.category_id, x.tags,
              x.embeddable, x.live_state, x.scheduled_start, x.topics, x.source, x.thumb, x.made_for_kids, x.lang, now()
       from jsonb_to_recordset($1::jsonb) as x(id text, channel_id text, channel_title text, title text, description text,
              published_at timestamptz, duration_s int, views bigint, category_id text, tags text, embeddable boolean,
              live_state text, scheduled_start timestamptz, topics text[], source text, thumb text, made_for_kids boolean, lang text)
       on conflict (id) do update set
         title = excluded.title, channel_title = excluded.channel_title, description = excluded.description,
         duration_s = excluded.duration_s, views = excluded.views, embeddable = excluded.embeddable,
         live_state = excluded.live_state, scheduled_start = excluded.scheduled_start, thumb = excluded.thumb,
         source = case when videos.source = 'lookup' then excluded.source else videos.source end,
         made_for_kids = excluded.made_for_kids, lang = excluded.lang,
         topics = (select coalesce(array_agg(distinct t), '{}') from unnest(videos.topics || excluded.topics) as t),
         fetched_at = now()`,
      [jsonParam(rows)],
    );
  }
}

/** Videos looked at on purpose (a search, a channel's page): kept for a couple of days, out of the picks. */
export const saveLookups = (db: Db, videos: Video[], topics: Topic[]) => upsertVideos(db, videos, topics, 'lookup');

/**
 * Files every video again under the current rules. Videos a search found keep their shelves, because the
 * search that found them is the only record of why they belong there.
 */
export async function reclassifyCatalog(db: Db, topics: Topic[]): Promise<void> {
  const r = await db.query<any>(
    `select v.id, v.title, v.channel_title, v.category_id, v.duration_s, c.topic as channel_topic
     from videos v left join channels c on c.id = v.channel_id where v.source <> 'search'`);
  const rows = r.rows.map((x) => {
    const t = new Set(classify({ title: x.title, channelTitle: x.channel_title, tags: '', description: '', categoryId: x.category_id, durationS: Number(x.duration_s) }, topics));
    if (x.channel_topic) t.add(x.channel_topic);
    return { id: x.id, topics: [...t] };
  });
  for (let i = 0; i < rows.length; i += 1000) {
    await db.query(
      `update videos v set topics = x.topics from jsonb_to_recordset($1::jsonb) as x(id text, topics text[]) where v.id = x.id`,
      [jsonParam(rows.slice(i, i + 1000))]);
  }
}

/** Puts videos already in the catalog on shelves that were just added. Only adds; nothing leaves the shelf it's on. */
export async function fileOnShelves(db: Db, shelves: Topic[]): Promise<void> {
  const r = await db.query<any>('select id, title, channel_title, category_id, duration_s from videos');
  const rows = r.rows.map((x) => ({
    id: x.id, topics: classify({ title: x.title, channelTitle: x.channel_title, tags: '', description: '', categoryId: x.category_id, durationS: Number(x.duration_s) }, shelves),
  })).filter((x) => x.topics.length > 0);
  for (let i = 0; i < rows.length; i += 1000) {
    await db.query(
      `update videos v set topics = (select coalesce(array_agg(distinct t), '{}') from unnest(v.topics || x.topics) as t)
       from jsonb_to_recordset($1::jsonb) as x(id text, topics text[]) where v.id = x.id`,
      [jsonParam(rows.slice(i, i + 1000))]);
  }
}

async function unknownIds(db: Db, ids: string[]): Promise<string[]> {
  if (ids.length === 0) return [];
  const r = await db.query<{ id: string }>(`select id from videos where id = any($1) and live_state = 'none' and source <> 'lookup'`, [ids]);
  const known = new Set(r.rows.map((x) => x.id));
  return ids.filter((id) => !known.has(id));
}

/** Looks videos up 50 at a time, several lookups at once. If some fail, the ones that answered are still returned, next to the first error. */
async function fetchDetails(yt: YouTube, ids: string[]): Promise<{ videos: Video[]; failed?: unknown }> {
  const batches = Array.from({ length: Math.ceil(ids.length / 50) }, (_, i) => ids.slice(i * 50, i * 50 + 50));
  const videos: Video[] = [];
  let failed: unknown;
  for (const r of await pooled(batches, DETAILS_AT_ONCE, (b) => yt.videoDetails(b), () => true)) {
    if (r?.status === 'fulfilled') videos.push(...r.value);
    else if (r) failed = failed ?? r.reason;
  }
  return { videos, failed };
}

/**
 * Looks up starter channels that haven't been looked up yet and adds them, filed under their shelf.
 * Each handle is asked about once, ever. A channel the owner already has keeps everything about it
 * (hidden stays hidden) and only gains the shelf. Returns how many channels were found this time.
 */
export async function addStarterChannels(deps: Deps, yt: YouTube, list = STARTER_CHANNELS): Promise<number> {
  const { db } = deps;
  const done = new Set((await kvGet<string[]>(db, 'starter:handles')) || []);
  const todo = list.filter((s) => !done.has(s.handle.toLowerCase()));
  if (todo.length === 0) return 0;
  let added = 0;
  let quota = false;
  for (let i = 0; i < todo.length && !quota; i += CHANNEL_BATCH) {
    const batch = todo.slice(i, i + CHANNEL_BATCH);
    const results = await Promise.allSettled(batch.map((s) => yt.resolveChannel('@' + s.handle)));
    const found: { id: string; title: string; topic: string }[] = [];
    results.forEach((r, j) => {
      const gone = r.status === 'rejected' && r.reason instanceof YouTubeError && (r.reason.status === 404 || r.reason.status === 400);
      if (r.status === 'fulfilled' || gone) done.add(batch[j].handle.toLowerCase()); // answered, found or not: don't ask again
      if (r.status === 'fulfilled' && r.value) found.push({ ...r.value, topic: batch[j].topic });
      if (r.status === 'rejected' && r.reason instanceof QuotaError) quota = true;
    });
    if (found.length) {
      await db.query(
        `insert into channels (id, title, source, topic) select x.id, x.title, 'default', x.topic
         from jsonb_to_recordset($1::jsonb) as x(id text, title text, topic text)
         on conflict (id) do update set topic = coalesce(channels.topic, excluded.topic)`,
        [jsonParam(found)]);
      added += found.length;
    }
    await kvSet(db, 'starter:handles', [...done]);
  }
  if (quota) throw new QuotaError();
  return added;
}

async function gatherUploads(deps: Deps, yt: YouTube, topics: Topic[], hiddenTopics: string[]): Promise<{ channels: number; videos: number; error?: string }> {
  const { db } = deps;
  let error: string | undefined;
  try { await addStarterChannels(deps, yt); } catch (e) { if (e instanceof QuotaError) error = e.message; /* anything else: try again next run */ }
  await syncSubscriptions(deps, yt);
  const chans = await db.query<{ id: string }>(
    `select id from (select id, uploads_checked_at,
       row_number() over (order by subscribed desc, recent_count desc, rating desc, watch_count desc, id) as place
     from channels
     where not hidden and rating > -3
       and (subscribed or watch_count > 0 or rating > 0 or source in ('manual', 'default'))
       and not (source = 'default' and topic = any($1::text[]) and not subscribed and watch_count = 0 and rating <= 0)
     ) x order by place > ${ALWAYS_CHECKED}, case when place > ${ALWAYS_CHECKED} then uploads_checked_at end nulls first, place
     limit ${MAX_CHANNELS}`,
    [hiddenTopics], // a starter channel nobody asked for isn't worth checking while its shelf is off
  );
  const ids: string[] = [];
  const ok: string[] = [];
  const answers = error ? [] : await pooled(chans.rows, CHANNELS_AT_ONCE, (c) => yt.channelUploads(c.id), (e) => e instanceof QuotaError);
  answers.forEach((r, i) => {
    if (r?.status === 'fulfilled') { ids.push(...r.value); ok.push(chans.rows[i].id); }
    else if (r?.reason instanceof QuotaError) error = r.reason.message;
    // any other failure is one channel's problem: skip it this round
  });
  if (ok.length) await db.query('update channels set uploads_checked_at = $2 where id = any($1)', [ok, deps.now()]);
  const { videos, failed } = await fetchDetails(yt, await unknownIds(db, [...new Set(ids)]));
  await upsertVideos(db, videos, topics, 'uploads');
  if (failed instanceof QuotaError) error = failed.message;
  else if (failed) throw failed;
  await db.query(`update channels c set live_prone = true where not live_prone and exists
                  (select 1 from videos v where v.channel_id = c.id and v.live_state <> 'none' and v.source <> 'lookup')`);
  return { channels: ok.length, videos: videos.length, error };
}

type Search = { topic: Topic; q: string };

/**
 * Today's search list: every topic's queries in one line, starting at a spot that moves each day. A shelf someone loves
 * gets one of its searches in every day, ahead of the line, as long as that leaves half the day for the rest.
 */
export function searchPlan(topics: Topic[], now: Date, love: string[] = []): Search[] {
  const all = topics.flatMap((topic) => topic.queries.map((q) => ({ topic, q })));
  if (all.length <= MAX_SEARCHES_PER_DAY) return all;
  const day = Math.floor(now.getTime() / 86400_000);
  const loved = topics.filter((t) => love.includes(t.id) && t.queries.length > 0);
  const most = Math.min(loved.length, MAX_SEARCHES_PER_DAY / 2);
  const first = Array.from({ length: most }, (_, i) => loved[(day * most + i) % loved.length])
    .map((topic) => ({ topic, q: topic.queries[day % topic.queries.length] }));
  const rest = all.filter((s) => !first.some((f) => f.topic.id === s.topic.id && f.q === s.q));
  const seats = Math.min(MAX_SEARCHES_PER_DAY - first.length, rest.length);
  const start = (day * seats) % rest.length;
  return [...first, ...Array.from({ length: seats }, (_, i) => rest[(start + i) % rest.length])];
}

/** The date in California, which is where and when YouTube's daily allowance starts over. */
function quotaDay(now: Date): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Los_Angeles', year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);
}

type SearchDay = { day: string; n: number };

/** The day's searches are counted in one place for everyone, because everyone uses the owner's key. */
async function addSearches(db: Db, now: Date, add: number, atLeast: number): Promise<void> {
  const day = quotaDay(now);
  // in one statement, so a search typed while a gather is running isn't lost from the count
  await (db.owner ?? db).query(
    `insert into kv (key, value) values ('search:day', jsonb_build_object('day', $1::text, 'n', greatest($2::int, $3::int)))
     on conflict (key) do update set updated_at = now(), value = jsonb_build_object('day', $1::text, 'n',
       greatest($3::int, $2::int + case when kv.value->>'day' = $1::text then (kv.value->>'n')::int else 0 end))`,
    [day, add, atLeast]);
}
/** Counts one search the owner typed. His come out of the same daily 100, so the gather does fewer to make room. */
export const countSearch = (db: Db, now: Date) => addSearches(db, now, 1, 0);
/** YouTube says the day's searches are gone: nothing else should try until tomorrow. */
export const spendSearches = (db: Db, now: Date) => addSearches(db, now, 0, SEARCH_DAILY_CAP);

async function gatherSearch(deps: Deps, yt: YouTube, topics: Topic[], wanted: Search[], blockWords: string[]): Promise<{ queries: number; videos: number; error?: string; skipped?: string }> {
  const { db } = deps;
  const now = deps.now();
  const day = quotaDay(now);
  const saved0 = await kvGet<SearchDay>(db.owner ?? db, 'search:day');
  const usedToday = saved0 && saved0.day === day ? saved0.n : 0;
  // people the owner invited stop one full run short, so the owner's own morning run always has room
  const cap = db.owner ? SEARCH_DAILY_CAP - MAX_SEARCHES_PER_DAY : SEARCH_DAILY_CAP;
  const plan = wanted.slice(0, Math.max(0, cap - usedToday));
  if (plan.length === 0) return { queries: 0, videos: 0, skipped: 'search-limit' };

  const after = new Date(now.getTime() - SEARCH_WINDOW_DAYS * 86400_000);
  const found = new Map<string, string>();
  let queries = 0;
  let attempted = 0;
  let saved = 0;
  let error: string | undefined;
  let outOfQuota = false;

  // Whatever goes wrong part-way, the searches that already answered are kept and saved below.
  const answers = await pooled(plan, SEARCHES_AT_ONCE, ({ topic, q }) =>
    yt.search(q, { publishedAfter: after, duration: topic.minMinutes >= 20 ? 'long' : 'medium' }), () => true);
  answers.forEach((r, i) => {
    if (!r) return; // never asked, because an earlier one failed
    attempted += 1;
    if (r.status === 'rejected') {
      outOfQuota = outOfQuota || r.reason instanceof QuotaError;
      error = error || (r.reason instanceof Error ? r.reason.message : String(r.reason));
      return;
    }
    queries += 1;
    for (const id of r.value) if (!found.has(id)) found.set(id, plan[i].topic.id);
  });
  // Count the tries, not the successes: a failed search still came out of the day's allowance.
  await addSearches(db, now, attempted, outOfQuota ? SEARCH_DAILY_CAP : 0);

  try {
    const fresh = await unknownIds(db, [...found.keys()]);
    const details = await fetchDetails(yt, fresh);
    const videos = details.videos.filter((v) => worthKeepingFromSearch(v, blockWords));
    await upsertVideos(db, videos, topics, 'search', found);
    saved = videos.length;
    const chans = [...new Map(videos.map((v) => [v.channelId, v.channelTitle])).entries()].filter(([id]) => id);
    if (chans.length) {
      await db.query(
        `insert into channels (id, title, source) select x.id, x.title, 'search'
         from jsonb_to_recordset($1::jsonb) as x(id text, title text) on conflict (id) do nothing`,
        [jsonParam(chans.map(([id, title]) => ({ id, title })))],
      );
    }
    if (details.failed) throw details.failed;
    // a search hit on a video already in the catalog still gets the search's topic
    const knownHits = [...found.entries()].filter(([id]) => !fresh.includes(id));
    if (knownHits.length) {
      await db.query(
        `update videos v set topics = (select coalesce(array_agg(distinct t), '{}') from unnest(v.topics || array[x.topic]) as t)
         from jsonb_to_recordset($1::jsonb) as x(id text, topic text) where v.id = x.id`,
        [jsonParam(knownHits.map(([id, topic]) => ({ id, topic })))],
      );
    }
  } catch (e) {
    error = error || (e instanceof Error ? e.message : String(e));
  }
  return { queries, videos: saved, error };
}

async function isStale(db: Db, key: string, maxAgeMs: number, now: Date): Promise<boolean> {
  const stamp = await kvGet<Stamp>(db, key);
  return !stamp || now.getTime() - Date.parse(stamp.at) >= maxAgeMs;
}

/** Pulls new videos into the catalog. Without `force` each kind only runs when its last run is old enough. */
export async function runGather(deps: Deps, opts: { force?: boolean; kinds?: ('uploads' | 'search')[] } = {}): Promise<GatherResult> {
  const { db } = deps;
  const kinds = opts.kinds ?? ['uploads', 'search'];
  const result: GatherResult = { skipped: [] };
  const secrets = await loadSecrets(db);
  if (!secrets.youtubeKey) return { skipped: ['no-key'] };
  const yt = new YouTube(secrets.youtubeKey, deps.fetch);
  const { topics, blockWords, hiddenTopics, taste } = await loadSettings(db);
  if ((await kvGet<number>(db, 'classify:version')) !== CLASSIFY_VERSION) {
    await reclassifyCatalog(db, topics);
    await kvSet(db, 'classify:version', CLASSIFY_VERSION);
  }

  const jobs: ['uploads' | 'search', string, number][] = [
    ['uploads', 'gather:uploads', UPLOADS_STALE_MS],
    ['search', 'gather:search', SEARCH_STALE_MS],
  ];
  for (const [kind, key, maxAge] of jobs) {
    if (!kinds.includes(kind)) continue;
    const started = deps.now();
    if (!opts.force && !(await isStale(db, key, maxAge, started))) { result.skipped.push(`${kind}-fresh`); continue; }
    let detail: any;
    let error: string | undefined;
    try {
      if (kind === 'uploads') {
        const r = await gatherUploads(deps, yt, topics, hiddenTopics);
        result.uploads = { channels: r.channels, videos: r.videos }; detail = result.uploads; error = r.error;
      } else {
        const r = await gatherSearch(deps, yt, topics, searchPlan(topics.filter((t) => !hiddenTopics.includes(t.id)), started, taste.love), blockWords);
        if (r.skipped) { result.skipped.push(r.skipped); continue; } // the day's searches are spent: not a failure, nothing to log
        result.search = { queries: r.queries, videos: r.videos }; detail = result.search; error = r.error;
      }
    } catch (e) {
      error = e instanceof Error ? e.message : String(e);
    }
    await kvSet(db, key, { at: started.toISOString() });
    await db.query('insert into gather_log (kind, started_at, finished_at, ok, detail) values ($1, $2, $3, $4, $5::jsonb)',
      [kind, started, deps.now(), !error, jsonParam({ ...(detail || {}), error, calls: yt.calls })]);
    if (error) { result.error = error; break; } // out of quota: the next kind would fail too
  }
  return result;
}

const FILL_SEARCHES = 12;

/**
 * Fills shelves the taste quiz just added, without waiting for tomorrow: first from the catalog, then with a few
 * searches, spread evenly. The ones switched off are only filed, so their videos stay out of the picks.
 */
export async function fillShelves(deps: Deps, ids: string[]): Promise<GatherResult> {
  const { db } = deps;
  const { topics, blockWords, hiddenTopics } = await loadSettings(db);
  const shelves = topics.filter((t) => ids.includes(t.id));
  if (shelves.length === 0) return { skipped: ['no-shelves'] };
  await fileOnShelves(db, shelves);
  const { youtubeKey } = await loadSecrets(db);
  if (!youtubeKey) return { skipped: ['no-key'] };
  const on = shelves.filter((t) => !hiddenTopics.includes(t.id));
  const most = Math.max(0, ...on.map((t) => t.queries.length));
  const wanted = Array.from({ length: most }, (_, i) => on.filter((t) => t.queries[i]).map((topic) => ({ topic, q: topic.queries[i] }))).flat().slice(0, FILL_SEARCHES);
  if (wanted.length === 0) return { skipped: [] };
  const r = await gatherSearch(deps, new YouTube(youtubeKey, deps.fetch), topics, wanted, blockWords);
  return r.skipped ? { skipped: [r.skipped] } : { search: { queries: r.queries, videos: r.videos }, skipped: [], error: r.error };
}

const ON_A_LIST = `exists (select 1 from kv where key like 'list:%' and value->'ids' ? v.id)`; // favorites and playlists keep their videos

/** Drops old catalog videos nobody touched, so the pool stays fresh and the free database stays small. */
export async function pruneCatalog(db: Db, now: Date): Promise<void> {
  const cutoff = new Date(now.getTime() - 60 * 86400_000);
  await db.query(
    `delete from videos v where coalesce(v.published_at, v.fetched_at) < $1 and v.live_state = 'none' and v.source <> 'lookup'
       and not exists (select 1 from vstate s where s.video_id = v.id and (s.later or s.progress_s > 0 or s.vote <> 0))
       and not ${ON_A_LIST}
       and not (exists (select 1 from channels c where c.id = v.channel_id and (c.subscribed or c.source = 'manual'))
                and v.id = (select n.id from videos n where n.channel_id = v.channel_id order by n.published_at desc nulls last, n.id limit 1))`,
    [cutoff],
  );
  // Search results are often old videos, so they go by when they were looked up: two days, or sixty once watched.
  await db.query(
    `delete from videos v where v.source = 'lookup'
       and not exists (select 1 from vstate s where s.video_id = v.id and (s.later or s.progress_s > 0 or s.vote <> 0))
       and not ${ON_A_LIST}
       and v.fetched_at < case when exists (select 1 from seen where seen.video_id = v.id) then $1::timestamptz else $2::timestamptz end`,
    [cutoff, new Date(now.getTime() - 2 * 86400_000)],
  );
  await db.query(`delete from kv where key like 'lookup:%' and updated_at < $1`, [new Date(now.getTime() - 86400_000)]);
  await db.query('delete from vstate s where not exists (select 1 from videos v where v.id = s.video_id)');
  await db.query(`delete from gather_log where started_at < $1`, [cutoff]);
}
