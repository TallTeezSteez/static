import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import type { Db, Deps } from '@/lib/types';
import { pruneCatalog, upsertVideos } from '@/lib/gather';
import { MAX_LISTS } from '@/lib/lists';
import { NOW, call, closeDb, makeDeps, signIn, testDb, vidId, video } from './helpers';

let db: Db;
let deps: Deps;
let cookie: string;
const api = (method: string, path: string, body?: unknown) => call(deps, method, path, body, cookie);
const put = (id: string, n: number, on = true) => api('PUT', '/api/lists', { id, videoId: vidId(n), on });
const ids = async (id: string) => (await api('GET', `/api/library/list?id=${id}`)).body.picks.map((p: any) => p.id);
const make = async (name: string) => (await api('POST', '/api/lists', { name })).body.id as string;

beforeEach(async () => {
  db = await testDb();
  deps = makeDeps(db);
  cookie = await signIn(deps);
  await upsertVideos(db, [1, 2, 3, 4].map((n) => video({ id: vidId(n), title: `Video ${n}` })), [], 'uploads');
});
afterAll(closeDb);

describe('favorites and playlists', () => {
  it('needs a sign-in', async () => {
    expect((await call(deps, 'GET', '/api/lists')).status).toBe(401);
  });

  it('starts with an empty Favorites, and puts the newest favorite first', async () => {
    expect((await api('GET', '/api/lists')).body.lists).toEqual([{ id: 'favorites', name: 'Favorites', ids: [] }]);
    await put('favorites', 1);
    await put('favorites', 2);
    await put('favorites', 2); // a second tap changes nothing
    expect(await ids('favorites')).toEqual([vidId(2), vidId(1)]);
    await put('favorites', 2, false);
    expect(await ids('favorites')).toEqual([vidId(1)]);
  });

  it('makes, fills, reorders, renames and deletes a playlist', async () => {
    const id = await make('  Elk   hunts ');
    for (const n of [1, 2, 3]) await put(id, n);
    expect(await ids(id)).toEqual([vidId(1), vidId(2), vidId(3)]);
    await api('PUT', '/api/lists', { id, videoId: vidId(3), swap: vidId(2) });
    expect(await ids(id)).toEqual([vidId(1), vidId(3), vidId(2)]);
    await api('PUT', '/api/lists', { id, videoId: vidId(3), swap: vidId(4) }); // 4 isn't on it
    expect(await ids(id)).toEqual([vidId(1), vidId(3), vidId(2)]);
    expect((await api('PUT', '/api/lists', { id, name: 'Hunts' })).status).toBe(200);
    const lib = (await api('GET', '/api/library')).body;
    expect(lib.playlists).toMatchObject([{ id, name: 'Hunts', count: 3 }]);
    expect(lib.playlists[0].thumbs).toHaveLength(3);
    expect((await api('DELETE', `/api/lists?id=${id}`)).status).toBe(200);
    expect((await api('GET', `/api/library/list?id=${id}`)).status).toBe(404);
    expect((await put(id, 1)).status).toBe(400);
  });

  it('loses nothing when several videos are saved at once', async () => {
    const id = await make('Fast');
    await Promise.all([1, 2, 3, 4].map((n) => put(id, n)));
    expect((await ids(id)).sort()).toEqual([1, 2, 3, 4].map(vidId));
  });

  it('turns away names and requests that make no sense', async () => {
    const id = await make('Hunts');
    for (const name of ['', '   ', 'hunts', 'FAVORITES', 'Watch later', 7]) expect((await api('POST', '/api/lists', { name })).status).toBe(400);
    expect((await api('PUT', '/api/lists', { id, name: 'HUNTS' })).status).toBe(200); // its own name, respelled
    expect((await api('PUT', '/api/lists', { id: 'favorites', name: 'Best' })).status).toBe(400);
    expect((await api('DELETE', '/api/lists?id=favorites')).status).toBe(404);
    expect((await api('PUT', '/api/lists', { id: 'settings', videoId: vidId(1), on: true })).status).toBe(400);
    expect((await api('PUT', '/api/lists', { id, videoId: 'nope', on: true })).status).toBe(400);
    expect((await put(id, 99)).status).toBe(400);
    expect((await api('PUT', '/api/lists', { id })).status).toBe(400);
  });

  it('stops at the most playlists it holds', async () => {
    for (let i = 0; i < MAX_LISTS; i++) expect((await api('POST', '/api/lists', { name: `List ${i}` })).status).toBe(200);
    expect((await api('POST', '/api/lists', { name: 'One more' })).status).toBe(400);
  });

  it('watching a video takes it off Watch Later but leaves it on the lists', async () => {
    const id = await make('Keep');
    await put(id, 1);
    await put('favorites', 1);
    await api('POST', '/api/event', { type: 'later', videoId: vidId(1) });
    expect(await ids('later')).toEqual([vidId(1)]);
    await api('POST', '/api/event', { type: 'seen', videoId: vidId(1) });
    expect(await ids('later')).toEqual([]);
    expect(await ids('recent')).toEqual([vidId(1)]);
    expect(await ids(id)).toEqual([vidId(1)]);
    const lib = (await api('GET', '/api/library')).body;
    expect(lib.favorites[0]).toMatchObject({ id: vidId(1), reason: 'You watched this' });
    expect(lib.counts).toEqual({ later: 0, continue: 0, recent: 1, favorites: 1 });
  });

  it('the nightly clean-up keeps every video that is on a list', async () => {
    const id = await make('Old gold');
    const old = new Date(NOW.getTime() - 90 * 86400_000).toISOString();
    await upsertVideos(db, [5, 6].map((n) => video({ id: vidId(n), publishedAt: old })), [], 'uploads');
    await upsertVideos(db, [7, 8].map((n) => video({ id: vidId(n), publishedAt: old })), [], 'lookup');
    await db.query(`update videos set fetched_at = $1 where id = any($2)`, [old, [7, 8].map(vidId)]);
    await put(id, 5);
    await put('favorites', 7);
    await pruneCatalog(db, NOW);
    const left = (await db.query<{ id: string }>('select id from videos order by id')).rows.map((r) => r.id);
    expect(left).toEqual([1, 2, 3, 4, 5, 7].map(vidId));
  });

  it("an invited person's lists are their own", async () => {
    await make('Mine');
    const link = (await api('POST', '/api/people/invite', { name: 'Sam' })).body.link as string;
    const joined = await call(deps, 'POST', '/api/join', { token: new URL(link).searchParams.get('invite'), password: 'long enough' });
    const theirs = (path: string, body?: unknown) => call(deps, body ? 'POST' : 'GET', path, body, joined.cookie!);
    expect((await theirs('/api/lists')).body.lists).toHaveLength(1);
    await theirs('/api/lists', { name: 'Theirs' });
    expect((await api('GET', '/api/lists')).body.lists.map((l: any) => l.name)).toEqual(['Favorites', 'Mine']);
  });
});
