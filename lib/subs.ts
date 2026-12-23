import type { Db, Deps, Pick } from './types';
import { jsonParam, kvGet, kvSet } from './db';
import { MIN_SECONDS } from './quality';
import { WATCHED, loadResults } from './search';
import { loadSecrets, loadSettings } from './settings';
import { saveLookups } from './gather';
import { QuotaError, YouTube, YouTubeError } from './youtube';

// Who he's subscribed to and what they put out. "Subscribed" is a channel brought in from YouTube or added by hand;
// channels Static found by itself don't count.

export const SUBSCRIBED = `(c.subscribed or c.source = 'manual') and not c.hidden`;
const PAGE = 40;
const FEED_DAYS = 60; // the catalog drops older videos, so further back the list would have holes
const LIVE_STALE_MS = 6 * 3600_000; // "live" from longer ago than this has probably ended
const CHANNEL_CACHE_MS = 3600_000;
const SYNC_EVERY_MS = 20 * 3600_000;
const PHOTOS_EVERY_MS = 7 * 86400_000;

/** The YouTube account whose public subscriptions Static matches. `error` is why the last match didn't work. */
export type SubAccount = { id: string; title: string; syncedAt: string | null; triedAt: string; error: string };
export type SubChannel = { id: string; title: string; photo: string; latest: string | null };
export type SubsPage = { channels: SubChannel[]; account: SubAccount | null; hasKey: boolean; lastCheck: string | null };
export type SubVideos = { picks: Pick[]; next: string | null };
export type SubChannelPage = { id: string; title: string; photo: string; subscribed: boolean; picks: Pick[]; note: string };
type Photos = { at: string; map: Record<string, string> };

const ACCOUNT = 'subs:account';
const REMOVED = 'subs:removed'; // channels he took off in Static, so the next match doesn't put them back
const PHOTOS = 'subs:photos';

/** Channel pictures, looked up 50 at a time and kept for a week. Without them the page shows letters instead. */
async function loadPhotos(deps: Deps, key: string | undefined, ids: string[]): Promise<Record<string, string>> {
  const now = deps.now();
  const saved = await kvGet<Photos>(deps.db, PHOTOS);
  const stale = !saved || now.getTime() - Date.parse(saved.at) > PHOTOS_EVERY_MS;
  const map = saved?.map || {};
  const ask = stale ? ids : ids.filter((id) => map[id] === undefined);
  if (!key || ask.length === 0) return map;
  try {
    const found = await new YouTube(key, deps.fetch).channelPhotos(ask);
    const next = { ...(stale ? {} : map), ...Object.fromEntries(ask.map((id) => [id, found[id] || ''])) };
    await kvSet(deps.db, PHOTOS, { at: stale ? now.toISOString() : saved!.at, map: next } satisfies Photos);
    return next;
  } catch { return map; }
}

/** Everyone he's subscribed to, whoever posted last first. */
export async function getSubs(deps: Deps): Promise<SubsPage> {
  const { db } = deps;
  const { youtubeKey } = await loadSecrets(db);
  const r = await db.query<any>(
    `select c.id, c.title, (select max(v.published_at) from videos v where v.channel_id = c.id and v.live_state <> 'upcoming') as latest
     from channels c where ${SUBSCRIBED} order by latest desc nulls last, lower(c.title)`);
  const photos = await loadPhotos(deps, youtubeKey, r.rows.map((x) => x.id));
  return {
    channels: r.rows.map((x) => ({ id: x.id, title: x.title || x.id, photo: photos[x.id] || '', latest: x.latest ? new Date(x.latest).toISOString() : null })),
    account: await kvGet<SubAccount>(db, ACCOUNT),
    hasKey: !!youtubeKey,
    lastCheck: (await kvGet<{ at: string }>(db, 'gather:uploads'))?.at || null,
  };
}

const withSeen = (picks: Pick[]) => picks.map((p) => ({ ...p, seen: p.reason === WATCHED }));

/** One page of what his channels put out, newest first. `after` is the last page's `next`. */
export async function getSubVideos(deps: Deps, after: string): Promise<SubVideos> {
  const now = deps.now().getTime();
  const [at, id] = after.split('|');
  const from = Number.isNaN(Date.parse(at)) ? null : new Date(at);
  const r = await deps.db.query<{ id: string; published_at: string }>(
    `select v.id, v.published_at from videos v join channels c on c.id = v.channel_id left join vstate s on s.video_id = v.id
     where ${SUBSCRIBED} and v.published_at >= $1
       and ((v.live_state = 'none' and v.duration_s >= ${MIN_SECONDS}) or (v.live_state = 'live' and v.fetched_at >= $2))
       and coalesce(s.vote, 0) >= 0 and coalesce(s.skipped, false) = false
       and ($3::timestamptz is null or (v.published_at, v.id) < ($3::timestamptz, $4::text))
     order by v.published_at desc, v.id desc limit ${PAGE + 1}`,
    [new Date(now - FEED_DAYS * 86400_000), new Date(now - LIVE_STALE_MS), from, id || '']);
  const page = r.rows.slice(0, PAGE);
  const last = page[page.length - 1];
  return {
    picks: withSeen(await loadResults(deps, page.map((x) => x.id))),
    next: r.rows.length > PAGE ? `${new Date(last.published_at).toISOString()}|${last.id}` : null,
  };
}

/** One channel's newest videos, asked from YouTube so a quiet channel isn't blank. What's already saved stands in when YouTube can't answer. */
export async function getSubChannel(deps: Deps, id: string): Promise<SubChannelPage | null> {
  const { db } = deps;
  const c = (await db.query<any>(`select c.title, (${SUBSCRIBED}) as subscribed from channels c where c.id = $1`, [id])).rows[0];
  if (!c) return null;
  const { youtubeKey } = await loadSecrets(db);
  const cacheKey = `lookup:channel:${id}`; // "lookup:" rows are cleared out nightly
  const cached = await kvGet<{ at: string }>(db, cacheKey);
  let note = '';
  if (youtubeKey && !(cached && deps.now().getTime() - Date.parse(cached.at) < CHANNEL_CACHE_MS)) {
    try {
      const yt = new YouTube(youtubeKey, deps.fetch);
      await saveLookups(db, await yt.videoDetails(await yt.channelUploads(id, 50)), (await loadSettings(db)).topics);
      await kvSet(db, cacheKey, { at: deps.now().toISOString() });
    } catch (e) {
      note = e instanceof QuotaError ? "Today's free YouTube limit is used up, so this may be missing older videos." : "YouTube isn't answering, so this may be missing older videos.";
    }
  }
  const r = await db.query<{ id: string }>(
    `select v.id from videos v where v.channel_id = $1 and v.live_state <> 'upcoming' and (v.live_state = 'live' or v.duration_s >= ${MIN_SECONDS})
     order by v.published_at desc nulls last, v.id desc limit 100`, [id]);
  const photos = await loadPhotos(deps, youtubeKey, [id]);
  return { id, title: c.title || id, photo: photos[id] || '', subscribed: c.subscribed, picks: withSeen(await loadResults(deps, r.rows.map((x) => x.id))), note };
}

/** Subscribes or unsubscribes in Static. YouTube itself isn't touched. */
export async function setSubscribed(db: Db, id: string, on: boolean): Promise<boolean> {
  const r = await db.query(
    on ? `update channels set subscribed = true, source = 'manual', hidden = false where id = $1 returning id`
      : `update channels set subscribed = false, source = case when source = 'manual' then 'history' else source end where id = $1 returning id`, [id]);
  if (r.rows.length === 0) return false;
  const removed = ((await kvGet<string[]>(db, REMOVED)) || []).filter((x) => x !== id);
  await kvSet(db, REMOVED, on ? removed : [...removed, id]);
  return true;
}

/** Makes Static's list the same as YouTube's. Channels added by hand stay on and ones he removed here stay off. */
async function matchList(deps: Deps, yt: YouTube, account: { id: string; title: string }): Promise<number> {
  const { db } = deps;
  const list = await yt.subscriptions(account.id); // throws before anything changes when a page is missing
  if (list.length === 0) throw new PrivateList();
  const removed = (await kvGet<string[]>(db, REMOVED)) || [];
  await db.query(
    `with list as (select x.id, x.title from jsonb_to_recordset($1::jsonb) as x(id text, title text) where not x.id = any($2::text[])),
     gone as (update channels c set subscribed = false where c.subscribed and c.source <> 'manual' and not exists (select 1 from list where list.id = c.id))
     insert into channels (id, title, source, subscribed) select id, title, 'sub', true from list
     on conflict (id) do update set subscribed = true, title = case when excluded.title <> '' then excluded.title else channels.title end`,
    [jsonParam(list), removed]);
  return list.length;
}

class PrivateList extends Error {
  constructor() { super('YouTube says these subscriptions are private.'); }
}
function whyNot(e: unknown): string {
  if (e instanceof QuotaError) return "Today's free YouTube limit is used up. Try tomorrow.";
  if (e instanceof PrivateList || (e instanceof YouTubeError && e.status === 403)) return new PrivateList().message;
  return "YouTube isn't answering right now. Try again in a minute.";
}

/** First time: finds the account from its @handle or link and brings its subscriptions in. */
export async function connectAccount(deps: Deps, input: string): Promise<{ account: SubAccount; count: number } | { error: string }> {
  const { youtubeKey } = await loadSecrets(deps.db);
  if (!youtubeKey) return { error: 'Add your YouTube key first (Settings > Sources).' };
  const yt = new YouTube(youtubeKey, deps.fetch);
  const text = input.trim();
  try {
    const found = await yt.resolveChannel(/^[A-Za-z0-9._-]{3,30}$/.test(text) && !/^UC.{22}$/.test(text) ? `@${text}` : text);
    if (!found) return { error: "Couldn't find that account. Check the handle: it starts with @ and shows when you click your picture on YouTube." };
    const count = await matchList(deps, yt, found);
    const at = deps.now().toISOString();
    const account: SubAccount = { ...found, syncedAt: at, triedAt: at, error: '' };
    await kvSet(deps.db, ACCOUNT, account);
    return { account, count };
  } catch (e) { return { error: whyNot(e) }; }
}

/** Stops matching. The channels already here stay. */
export const disconnectAccount = (db: Db) => db.query('delete from kv where key = $1', [ACCOUNT]);

/** The daily match. If it can't be done the list stays as it was and the page says why. */
export async function syncSubscriptions(deps: Deps, yt: YouTube): Promise<void> {
  const account = await kvGet<SubAccount>(deps.db, ACCOUNT);
  const now = deps.now();
  if (!account || now.getTime() - Date.parse(account.triedAt) < SYNC_EVERY_MS) return;
  let next: SubAccount = { ...account, triedAt: now.toISOString(), error: '' };
  try { await matchList(deps, yt, account); next.syncedAt = now.toISOString(); }
  catch (e) { next = { ...next, error: whyNot(e) }; }
  await kvSet(deps.db, ACCOUNT, next);
}
