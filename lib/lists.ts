import { randomBytes } from 'node:crypto';
import type { Db, Deps, Pick } from './types';
import { jsonParam, kvGet, safeText } from './db';
import { getLibrary, type Library } from './events';
import { loadResults } from './search';

// Favorites and playlists. Each is one kv row, "list:<id>", holding a name and video ids in order. Everyone has their
// own kv table, so nobody sees anyone else's. Every change is one SQL statement, so two quick taps can't undo each other.

export const FAVORITES = 'favorites';
export const MAX_LISTS = 50;
export const MAX_VIDEOS = 500;
const MAX_NAME = 60;
const LIST_ID = /^(favorites|l_[0-9a-f]{12})$/;
const VIDEO_ID = /^[A-Za-z0-9_-]{11}$/;
const ROW_SIZE = 20; // cards in a row on the Library page; the list's own page has them all

type Saved = { name: string; ids: string[]; at: string };
export type VideoList = { id: string; name: string; ids: string[] };
export type Tile = { id: string; name: string; count: number; thumbs: string[] };
export type LibraryPage = Library & { favorites: Pick[]; playlists: Tile[]; counts: Record<ListPageId, number> };
export type ListPage = { id: string; name: string; picks: Pick[] };
type ListPageId = 'later' | 'continue' | 'recent' | 'favorites';
export type Result<T> = T | { error: string };

const keyOf = (id: string) => `list:${id}`;
const cleanName = (v: unknown) => (typeof v === 'string' ? safeText(v).trim().replace(/\s+/g, ' ').slice(0, MAX_NAME).trim() : '');
export const isListId = (v: unknown): v is string => typeof v === 'string' && LIST_ID.test(v);

/** Favorites first (there even when empty), then playlists in the order they were made. */
export async function loadLists(db: Db): Promise<VideoList[]> {
  const r = await db.query<{ key: string; value: Saved }>(`select key, value from kv where key like 'list:%' order by value->>'at', key`);
  const all = r.rows.map((x) => ({ id: x.key.slice('list:'.length), name: x.value.name, ids: x.value.ids }));
  return [all.find((l) => l.id === FAVORITES) || { id: FAVORITES, name: 'Favorites', ids: [] }, ...all.filter((l) => l.id !== FAVORITES)];
}

async function nameTaken(db: Db, name: string, except = ''): Promise<boolean> {
  const n = name.toLowerCase();
  return n === 'watch later' || (await loadLists(db)).some((l) => l.id !== except && l.name.toLowerCase() === n);
}

export async function createList(deps: Deps, input: unknown): Promise<Result<VideoList>> {
  const name = cleanName(input);
  if (!name) return { error: 'Type a name first.' };
  if ((await loadLists(deps.db)).length > MAX_LISTS) return { error: `Static holds ${MAX_LISTS} playlists at most.` };
  if (await nameTaken(deps.db, name)) return { error: 'You already have a list with that name.' };
  const id = `l_${randomBytes(6).toString('hex')}`;
  const value: Saved = { name, ids: [], at: deps.now().toISOString() };
  await deps.db.query('insert into kv (key, value) values ($1, $2::jsonb)', [keyOf(id), jsonParam(value)]);
  return { id, name, ids: [] };
}

export async function renameList(db: Db, id: string, input: unknown): Promise<Result<{ name: string }>> {
  const name = cleanName(input);
  if (id === FAVORITES) return { error: 'Favorites keeps its name.' };
  if (!name) return { error: 'Type a name first.' };
  if (await nameTaken(db, name, id)) return { error: 'You already have a list with that name.' };
  const r = await db.query(`update kv set value = jsonb_set(value, '{name}', $2::jsonb), updated_at = now() where key = $1 returning key`, [keyOf(id), jsonParam(name)]);
  return r.rows.length ? { name } : { error: 'That playlist is gone.' };
}

export async function deleteList(db: Db, id: string): Promise<boolean> {
  if (id === FAVORITES) return false;
  return (await db.query('delete from kv where key = $1 returning key', [keyOf(id)])).rows.length > 0;
}

/** Puts a video on a list or takes it off. Doing either twice changes nothing. */
export async function setInList(deps: Deps, id: string, videoId: unknown, on: boolean): Promise<Result<{ ok: true }>> {
  const { db } = deps;
  if (typeof videoId !== 'string' || !VIDEO_ID.test(videoId)) return { error: 'Which video?' };
  if (!on) {
    await db.query(`update kv set value = jsonb_set(value, '{ids}', (value->'ids') - $2::text), updated_at = now() where key = $1`, [keyOf(id), videoId]);
    return { ok: true };
  }
  if (!(await db.query('select 1 from videos where id = $1', [videoId])).rows.length) return { error: "Static doesn't have that video any more." };
  if (id === FAVORITES) {
    const empty: Saved = { name: 'Favorites', ids: [], at: deps.now().toISOString() };
    await db.query('insert into kv (key, value) values ($1, $2::jsonb) on conflict (key) do nothing', [keyOf(id), jsonParam(empty)]);
  }
  const joined = id === FAVORITES ? `jsonb_build_array($2::text) || (value->'ids')` : `(value->'ids') || jsonb_build_array($2::text)`;
  const r = await db.query(
    `update kv set value = jsonb_set(value, '{ids}', ${joined}), updated_at = now()
     where key = $1 and not (value->'ids' ? $2::text) and jsonb_array_length(value->'ids') < ${MAX_VIDEOS} returning key`, [keyOf(id), videoId]);
  if (r.rows.length) return { ok: true };
  const now = await kvGet<Saved>(db, keyOf(id));
  if (!now) return { error: 'That playlist is gone.' };
  return now.ids.includes(videoId) ? { ok: true } : { error: `That list is full (${MAX_VIDEOS} videos).` };
}

/** Trades two videos' places, which is how one moves a step earlier or later. */
export async function moveInList(db: Db, id: string, videoId: unknown, other: unknown): Promise<Result<{ ok: true }>> {
  if (typeof videoId !== 'string' || typeof other !== 'string' || !VIDEO_ID.test(videoId) || !VIDEO_ID.test(other)) return { error: 'Which video?' };
  // the two trade places inside the saved order, whatever else was added or removed meanwhile
  await db.query(
    `update kv set value = jsonb_set(value, '{ids}', (
       select jsonb_agg(case x.v when $2::text then $3::text when $3::text then $2::text else x.v end order by x.n)
       from jsonb_array_elements_text(value->'ids') with ordinality as x(v, n))), updated_at = now()
     where key = $1 and value->'ids' ?& array[$2::text, $3::text]`, [keyOf(id), videoId, other]);
  return { ok: true };
}

/** The Library page: the first cards of each row, how many there are in all, and a tile per playlist. */
export async function getLibraryPage(deps: Deps): Promise<LibraryPage> {
  const [lib, [favorites, ...playlists]] = [await getLibrary(deps), await loadLists(deps.db)];
  const thumbs = await deps.db.query<{ id: string; thumb: string }>(`select id, thumb from videos where id = any($1) and thumb <> ''`, [playlists.flatMap((l) => l.ids)]);
  const thumbOf = new Map(thumbs.rows.map((x) => [x.id, x.thumb]));
  const count = async (id: 'later' | 'continue' | 'recent') => Number((await deps.db.query<{ n: string }>(`select count(*) as n ${FROM[id]}`)).rows[0].n);
  return {
    ...lib,
    later: lib.later.slice(0, ROW_SIZE), continueWatching: lib.continueWatching.slice(0, ROW_SIZE), recent: lib.recent.slice(0, ROW_SIZE),
    favorites: await loadListPicks(deps, favorites.ids.slice(0, ROW_SIZE)),
    playlists: playlists.map((l) => ({ id: l.id, name: l.name, count: l.ids.length, thumbs: l.ids.flatMap((v) => thumbOf.get(v) || []).slice(0, 4) })),
    counts: { later: await count('later'), continue: await count('continue'), recent: await count('recent'), favorites: favorites.ids.length },
  };
}

const FROM = {
  later: 'from videos v join vstate s on s.video_id = v.id where s.later',
  continue: 'from videos v join vstate s on s.video_id = v.id where s.progress_s > 30 and not exists (select 1 from seen where seen.video_id = v.id)',
  recent: `from videos v join seen s on s.video_id = v.id where s.source = 'app'`,
};
const BUILT_IN = {
  later: { name: 'Watch Later', order: 's.updated_at desc' },
  continue: { name: 'Continue watching', order: 's.updated_at desc' },
  recent: { name: 'Recently watched', order: 's.at desc' },
};

/** Everything on one list, for its own page. */
export async function getListPage(deps: Deps, id: string): Promise<ListPage | null> {
  if (id === 'later' || id === 'continue' || id === 'recent') {
    const r = await deps.db.query<{ id: string }>(`select v.id ${FROM[id]} order by ${BUILT_IN[id].order} limit ${MAX_VIDEOS}`);
    return { id, name: BUILT_IN[id].name, picks: await loadListPicks(deps, r.rows.map((x) => x.id)) };
  }
  const list = isListId(id) ? (await loadLists(deps.db)).find((l) => l.id === id) : undefined;
  return list ? { id, name: list.name, picks: await loadListPicks(deps, list.ids) } : null;
}

/** A saved stream plays as a normal video: by the time he opens the list it has usually ended, and a playlist has to move on to the next one. */
async function loadListPicks(deps: Deps, ids: string[]): Promise<Pick[]> {
  return (await loadResults(deps, ids)).map(({ live: _live, ...pick }) => pick);
}
