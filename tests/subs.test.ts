import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import type { Db, Deps, Fetch, Video } from '@/lib/types';
import { pruneCatalog, upsertVideos } from '@/lib/gather';
import { saveSecrets } from '@/lib/settings';
import { NOW, call, chanId, closeDb, fakeFetch, makeDeps, signIn, testDb, vidId, video } from './helpers';

const [A, B, C, ME] = ['A', 'B', 'C', 'M'].map(chanId);
const daysAgo = (d: number) => new Date(NOW.getTime() - d * 86400_000).toISOString();
const later = (hours: number) => () => new Date(NOW.getTime() + hours * 3600_000);

let db: Db;
let deps: Deps;
let cookie: string;
const api = (method: string, path: string, body?: unknown, d = deps) => call(d, method, path, body, cookie);
const channel = (id: string, title: string, subscribed = true, source = 'sub') =>
  db.query('insert into channels (id, title, subscribed, source) values ($1, $2, $3, $4)', [id, title, subscribed, source]);
const add = (videos: (Partial<Video> & { id: string })[]) => upsertVideos(db, videos.map(video), [], 'uploads');
const feed = async (after = '') => (await api('GET', `/api/subs/videos?after=${encodeURIComponent(after)}`)).body;
const names = async () => (await api('GET', '/api/subs')).body.channels.map((c: any) => c.title);

/** YouTube with one account whose subscriptions are `list` (null: private). */
function youtube(list: () => string[] | null): Fetch {
  return fakeFetch([
    ['/subscriptions?', (url) => {
      const all = list();
      if (!all) return new Response(JSON.stringify({ error: { errors: [{ reason: 'subscriptionForbidden' }], message: 'not allowed' } }), { status: 403 });
      const at = Number(new URL(url).searchParams.get('pageToken') || 0); // one per page, to prove every page is read
      return { items: all.slice(at, at + 1).map((id) => ({ snippet: { title: `Chan ${id[2]}`, resourceId: { channelId: id } } })), ...(at + 1 < all.length ? { nextPageToken: String(at + 1) } : {}) };
    }],
    [/channels\?.*forHandle=%40sampleuser/, () => ({ items: [{ id: ME, snippet: { title: 'Me' } }] })],
    [/channels\?.*[?&]id=/, (url) => ({ items: new URL(url).searchParams.get('id')!.split(',').map((id) => ({ id, snippet: { title: id, thumbnails: { medium: { url: `https://p/${id[2]}` } } } })) })],
    ['/playlistItems?', () => ({ items: [] })],
    ['/channels?', () => ({ items: [] })],
  ]);
}

beforeEach(async () => {
  db = await testDb();
  deps = makeDeps(db, { fetch: youtube(() => [A, B]) });
  cookie = await signIn(deps);
});
afterAll(closeDb);

describe('subscriptions: videos', () => {
  it('needs a sign-in', async () => {
    expect((await call(deps, 'GET', '/api/subs')).status).toBe(401);
  });

  it('lists only subscribed channels, newest first, without Shorts, upcoming streams or turned-down videos', async () => {
    await channel(A, 'Alpha');
    await channel(B, 'Bravo', false, 'manual');
    await channel(C, 'Found by a search', false, 'search');
    await add([
      { id: vidId(1), channelId: A, publishedAt: daysAgo(3) }, { id: vidId(2), channelId: B, publishedAt: daysAgo(1) },
      { id: vidId(3), channelId: C, publishedAt: daysAgo(0) }, { id: vidId(4), channelId: A, durationS: 45 },
      { id: vidId(5), channelId: A, liveState: 'upcoming', durationS: 0 }, { id: vidId(6), channelId: A }, { id: vidId(7), channelId: A, publishedAt: daysAgo(70) },
    ]);
    await api('POST', '/api/event', { type: 'down', videoId: vidId(6) });
    await api('POST', '/api/event', { type: 'seen', videoId: vidId(1) });
    const { picks, next } = await feed();
    expect(picks.map((p: any) => [p.id, p.seen])).toEqual([[vidId(2), false], [vidId(1), true]]);
    expect(next).toBeNull();
    await api('POST', '/api/event', { type: 'hide_channel', channelId: B });
    expect((await feed()).picks.map((p: any) => p.id)).toEqual([vidId(1)]);
  });

  it('pages through without repeating or skipping, even when many share a time', async () => {
    await channel(A, 'Alpha');
    await add(Array.from({ length: 95 }, (_, i) => ({ id: vidId(i), channelId: A, publishedAt: daysAgo(1 + Math.floor(i / 30)) })));
    const got: string[] = [];
    let after: string | null = '';
    while (after !== null) { const r: any = await feed(after); got.push(...r.picks.map((p: any) => p.id)); after = r.next; }
    expect(got).toHaveLength(95);
    expect(new Set(got).size).toBe(95);
  });
});

describe('subscriptions: channels', () => {
  it('puts whoever posted last first, with pictures', async () => {
    await saveSecrets(db, { youtubeKey: 'k' });
    await channel(A, 'Alpha');
    await channel(B, 'Bravo');
    await channel(C, 'Charlie');
    await add([{ id: vidId(1), channelId: A, publishedAt: daysAgo(3) }, { id: vidId(2), channelId: B, publishedAt: daysAgo(1) }]);
    const { channels } = (await api('GET', '/api/subs')).body;
    expect(channels.map((c: any) => [c.title, c.photo])).toEqual([['Bravo', 'https://p/B'], ['Alpha', 'https://p/A'], ['Charlie', 'https://p/C']]);
  });

  it('opens a channel from YouTube without putting its old videos in the picks', async () => {
    await saveSecrets(db, { youtubeKey: 'k' });
    await channel(A, 'Alpha');
    const f = fakeFetch([
      ['/playlistItems?', () => ({ items: [{ contentDetails: { videoId: vidId(1) } }] })],
      ['/videos?', () => ({ items: [{ id: vidId(1), snippet: { channelId: A, title: 'Old one', publishedAt: daysAgo(300) }, contentDetails: { duration: 'PT20M' } }] })],
      ['/channels?', () => ({ items: [] })],
    ]);
    const d = { ...deps, fetch: f };
    expect((await api('GET', `/api/subs/channel?id=${A}`, undefined, d)).body).toMatchObject({ title: 'Alpha', subscribed: true, note: '', picks: [{ title: 'Old one' }] });
    expect((await api('GET', '/api/picks', undefined, d)).body.picks).toEqual([]);
    const asked = f.calls.length;
    await api('GET', `/api/subs/channel?id=${A}`, undefined, d);
    expect(f.calls.length).toBe(asked); // the second look inside the hour is free
    expect((await api('GET', `/api/subs/channel?id=${C}`)).status).toBe(404);
  });

  it('keeps a quiet channel\'s newest video through the clean-up', async () => {
    await channel(A, 'Alpha');
    await channel(C, 'Not subscribed', false, 'search');
    await add([{ id: vidId(1), channelId: A, publishedAt: daysAgo(200) }, { id: vidId(2), channelId: A, publishedAt: daysAgo(300) }, { id: vidId(3), channelId: C, publishedAt: daysAgo(200) }]);
    await pruneCatalog(db, NOW);
    expect((await db.query('select id from videos')).rows).toEqual([{ id: vidId(1) }]);
  });
});

describe('subscriptions: matching YouTube', () => {
  it('brings in every page of the list, then follows changes daily', async () => {
    await saveSecrets(db, { youtubeKey: 'k' });
    let list: string[] | null = [A, B];
    const at = (h: number) => ({ ...deps, fetch: youtube(() => list), now: later(h) });
    expect((await api('POST', '/api/subs/account', { input: 'sampleuser' }, at(0))).body).toMatchObject({ count: 2, account: { id: ME, title: 'Me', error: '' } });
    expect(await names()).toEqual(['Chan A', 'Chan B']);

    list = [B, C]; // unsubscribed from A and subscribed to C on YouTube
    await api('POST', '/api/refresh', { force: true, only: 'channels' }, at(5)); // too soon to look again
    expect(await names()).toEqual(['Chan A', 'Chan B']);
    await api('POST', '/api/refresh', { force: true, only: 'channels' }, at(25));
    expect(await names()).toEqual(['Chan B', 'Chan C']);

    list = null; // switched back to private: the list stays and the page says why
    await api('POST', '/api/refresh', { force: true, only: 'channels' }, at(50));
    expect(await names()).toEqual(['Chan B', 'Chan C']);
    expect((await api('GET', '/api/subs')).body.account.error).toMatch(/private/);
  });

  it('keeps channels added by hand, and leaves off ones removed here', async () => {
    await saveSecrets(db, { youtubeKey: 'k' });
    await api('POST', '/api/channels', { input: C });
    await api('POST', '/api/subs/account', { input: '@sampleuser' });
    await api('PUT', '/api/subs', { id: A, on: false });
    await api('POST', '/api/refresh', { force: true, only: 'channels' }, { ...deps, now: later(25) });
    expect((await api('GET', '/api/subs')).body.channels.map((c: any) => c.id)).toEqual([B, C]);
    await api('PUT', '/api/subs', { id: A, on: true });
    expect((await api('GET', '/api/subs')).body.channels).toHaveLength(3);
  });

  it('changes nothing when the subscriptions are private or the account is unknown', async () => {
    await saveSecrets(db, { youtubeKey: 'k' });
    await channel(A, 'Alpha');
    for (const list of [null, []]) {
      const r = await api('POST', '/api/subs/account', { input: '@sampleuser' }, { ...deps, fetch: youtube(() => list) });
      expect([r.status, r.body.error]).toEqual([400, 'YouTube says these subscriptions are private.']);
    }
    expect((await api('POST', '/api/subs/account', { input: '@nobody' })).body.error).toMatch(/find that account/);
    expect(await names()).toEqual(['Alpha']);
  });
});
